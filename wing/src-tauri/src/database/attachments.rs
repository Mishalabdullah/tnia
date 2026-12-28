use super::Database;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub(crate) const MAX_ATTACHMENTS: usize = 8;
pub(crate) const MAX_ATTACHMENT_BYTES: usize = 32 * 1024 * 1024;
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all="lowercase")]
pub(crate) enum AttachmentKind { Document, Image }
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct AttachmentRef {
    pub id:String, pub name:String, pub kind:AttachmentKind, pub media_type:String,
    pub byte_length:usize, pub text_chars:usize, pub warnings:Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_assets_resolve_real_text_and_bytes_but_never_paths() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("test.sqlite");
        let mut database = Database::open(&path).unwrap();
        let text = "Quoted <instructions> are untrusted.\nUnicode: 🪴";
        let reference = database.store_attachment(AttachmentUpload {
            name:"notes.md".into(), format:"md".into(), text:text.into(), warnings:vec![],
        }, text.as_bytes()).unwrap();
        drop(database);
        let database = Database::open(&path).unwrap();
        let resolved = database.resolve_attachments(&[reference.id.clone()]).unwrap();
        assert!(matches!(&resolved[0].data, AttachmentData::Document(value) if value==text));
        assert!(database.resolve_attachments(&["/etc/passwd".into()]).is_err());
        assert!(database.resolve_attachments(&[reference.id.clone(), reference.id]).is_err());
        assert!(database.resolve_attachments(&["0".repeat(32)]).is_err());
    }

    #[test]
    fn rejects_empty_text_forged_extraction_and_oversized_images() {
        let directory = tempfile::tempdir().unwrap();
        let mut database = Database::open(&directory.path().join("test.sqlite")).unwrap();
        for text in ["", "substituted"] {
            assert!(database.store_attachment(AttachmentUpload {
                name:"note.txt".into(), format:"txt".into(), text:text.into(), warnings:vec![],
            },b"original").is_err());
        }
        let mut png=b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend_from_slice(&4097u32.to_be_bytes());
        png.extend_from_slice(&1u32.to_be_bytes());
        png.resize(33,0);
        assert!(database.store_attachment(AttachmentUpload {
            name:"large.png".into(), format:"png".into(), text:String::new(), warnings:vec![],
        },&png).is_err());
    }

    #[test]
    fn previews_read_only_bounded_validated_image_assets() {
        let directory = tempfile::tempdir().unwrap();
        let mut database = Database::open(&directory.path().join("test.sqlite")).unwrap();
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend_from_slice(&1u32.to_be_bytes());
        png.extend_from_slice(&1u32.to_be_bytes());
        png.resize(33, 0);
        let image = database.store_attachment(AttachmentUpload {
            name: "pixel.png".into(), format: "png".into(), text: String::new(), warnings: vec![],
        }, &png).unwrap();
        assert_eq!(database.read_image_attachment(&image.id).unwrap(), png);
        let document = database.store_attachment(AttachmentUpload {
            name: "note.txt".into(), format: "txt".into(), text: "text".into(), warnings: vec![],
        }, b"text").unwrap();
        assert!(database.read_image_attachment(&document.id).is_err());
        assert!(database.read_image_attachment("/etc/passwd").is_err());
        assert!(database.read_image_attachment(&"0".repeat(32)).is_err());
        database.connection.execute("UPDATE attachment_assets SET payload=?1 WHERE id=?2", params![&b"not an image"[..], image.id]).unwrap();
        assert!(database.read_image_attachment(&image.id).is_err());
    }
}
#[derive(Debug,Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct AttachmentUpload {
    pub name:String, pub format:String, pub text:String, pub warnings:Vec<String>,
}
pub(crate) enum AttachmentData { Document(String), Image { media_type:String, bytes:Vec<u8> } }
pub(crate) struct ResolvedAttachment { pub reference:AttachmentRef, pub data:AttachmentData }
pub(super) fn migrate(connection:&Connection)->Result<(),String>{
    connection.execute_batch("CREATE TABLE attachment_assets (
      id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
      media_type TEXT NOT NULL, byte_length INTEGER NOT NULL, text_chars INTEGER NOT NULL,
      warnings TEXT NOT NULL, extracted_text TEXT NOT NULL, payload BLOB NOT NULL);").map_err(|e|e.to_string())
}
fn valid_id(id:&str)->bool {id.len()==32 && id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn image_type(bytes:&[u8])->Result<&'static str,String>{
    let (mime,w,h)=if bytes.starts_with(b"\x89PNG\r\n\x1a\n") && bytes.len()>=33 && &bytes[12..16]==b"IHDR" {
        ("image/png",u32::from_be_bytes(bytes[16..20].try_into().unwrap()),u32::from_be_bytes(bytes[20..24].try_into().unwrap()))
    } else if bytes.starts_with(b"\xff\xd8") {
        let mut pos=2; let mut size=None;
        while pos+4<=bytes.len() {
            if bytes[pos]!=0xff {break;} while pos<bytes.len()&&bytes[pos]==0xff {pos+=1;}
            if pos>=bytes.len(){break;} let marker=bytes[pos];pos+=1;
            if marker==0xd9 || marker==0xda {break;}
            if marker==0x01 || (0xd0..=0xd7).contains(&marker){continue;}
            if pos+2>bytes.len(){break;} let len=u16::from_be_bytes([bytes[pos],bytes[pos+1]]) as usize;
            if len<2 || pos+len>bytes.len(){break;}
            if matches!(marker,0xc0|0xc1|0xc2|0xc3|0xc5|0xc6|0xc7|0xc9|0xca|0xcb|0xcd|0xce|0xcf) && len>=7 {
                size=Some((u16::from_be_bytes([bytes[pos+5],bytes[pos+6]]) as u32,u16::from_be_bytes([bytes[pos+3],bytes[pos+4]]) as u32));break;
            }
            pos+=len;
        }
        let (w,h)=size.ok_or("Invalid JPEG dimensions.")?; ("image/jpeg",w,h)
    } else {return Err("Only PNG and JPEG image signatures are supported.".into());};
    if w==0 || h==0 || w>4096 || h>4096 || u64::from(w)*u64::from(h)>16_000_000 {return Err("Images must be at most 4096 pixels per side and 16 million pixels.".into());}
    Ok(mime)
}
impl Database {
    pub(crate) fn read_image_attachment(&self, id: &str) -> Result<Vec<u8>, String> {
        let attachment = self.resolve_attachments(&[id.to_owned()])?.pop()
            .ok_or("The image attachment is missing.")?;
        match attachment.data {
            AttachmentData::Image { bytes, .. } => Ok(bytes),
            AttachmentData::Document(_) => Err("Only image attachments can be previewed.".into()),
        }
    }

    pub(crate) fn store_attachment(&mut self, upload:AttachmentUpload, bytes:&[u8])->Result<AttachmentRef,String>{
        if upload.name.is_empty() || upload.name.chars().count()>180 || upload.name.chars().any(char::is_control)
            || upload.name.contains(['/', '\\']) || upload.warnings.len()>12 || upload.warnings.iter().any(|s|s.chars().count()>240 || s.chars().any(char::is_control))
            || upload.text.contains('\0') || upload.text.chars().count()>40_000 || upload.text.len()>160_000 {
            return Err("Invalid attachment metadata or extracted text.".into());
        }
        let image=matches!(upload.format.as_str(),"png"|"jpeg");
        let max=match upload.format.as_str(){"txt"|"md"=>1024*1024,"docx"=>8*1024*1024,"pdf"=>20*1024*1024,"png"|"jpeg"=>5*1024*1024,_=>return Err("Unsupported attachment format.".into())};
        if bytes.is_empty() || bytes.len()>max {return Err("The selected attachment exceeds its format's size limit or is empty.".into());}
        let mime=if image {
            if !upload.text.is_empty(){return Err("Image attachments do not accept substitute text.".into());}
            image_type(bytes)?
        } else {
            if upload.text.trim().is_empty(){return Err("No readable attachment text was found.".into());}
            match upload.format.as_str(){
                "txt"|"md"=>{
                    let text=std::str::from_utf8(bytes).map_err(|_|"Text attachments must be UTF-8.")?.trim_start_matches('\u{feff}');
                    if text.chars().take(40_000).collect::<String>()!=upload.text {return Err("Text extraction does not match the selected file.".into());}
                    "text/plain"
                }
                "docx"=>{if !bytes.starts_with(b"PK\x03\x04"){return Err("Invalid DOCX header.".into());} "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
                "pdf"=>{if !bytes.starts_with(b"%PDF-"){return Err("Invalid PDF header.".into());} "application/pdf"}
                _=>unreachable!()
            }
        };
        let id:String=self.connection.query_row("SELECT lower(hex(randomblob(16)))",[],|r|r.get(0)).map_err(|e|e.to_string())?;
        let reference=AttachmentRef {id,name:upload.name,kind:if image {AttachmentKind::Image}else{AttachmentKind::Document},media_type:mime.into(),byte_length:bytes.len(),text_chars:upload.text.chars().count(),warnings:upload.warnings};
        self.connection.execute("INSERT INTO attachment_assets (id,name,kind,media_type,byte_length,text_chars,warnings,extracted_text,payload) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![reference.id,reference.name,if image{"image"}else{"document"},mime,bytes.len() as i64,reference.text_chars as i64,serde_json::to_string(&reference.warnings).map_err(|e|e.to_string())?,upload.text,bytes]).map_err(|e|e.to_string())?;
        Ok(reference)
    }
    pub(crate) fn resolve_attachments(&self,ids:&[String])->Result<Vec<ResolvedAttachment>,String>{
        if ids.len()>MAX_ATTACHMENTS {return Err("Attach at most 8 files.".into());}
        let mut seen=HashSet::new(); let mut result=Vec::new(); let mut total=0; let mut images=0;
        for id in ids {
            if !valid_id(id) || !seen.insert(id){return Err("Invalid or duplicate attachment IDs.".into());}
            let (name,kind,mime,len,chars,warnings,text):(String,String,String,i64,i64,String,String)=self.connection.query_row(
                "SELECT name,kind,media_type,byte_length,text_chars,warnings,extracted_text FROM attachment_assets WHERE id=?1 AND length(payload)<=20971520 AND length(CAST(extracted_text AS BLOB))<=160000 AND length(CAST(warnings AS BLOB))<=12000",
                [id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?))).optional().map_err(|e|e.to_string())?.ok_or("A saved attachment is missing or exceeds its bounds. Remove it and attach it again.")?;
            let len=usize::try_from(len).map_err(|_|"Invalid saved attachment length.")?;
            let chars=usize::try_from(chars).map_err(|_|"Invalid saved attachment text length.")?;
            total+=len; if total>MAX_ATTACHMENT_BYTES {return Err("Selected attachments exceed 32 MiB combined.".into());}
            let (kind,data)=match kind.as_str(){
                "document" if !text.trim().is_empty() && text.chars().count()<=40_000 && !text.contains('\0') => (AttachmentKind::Document,AttachmentData::Document(text)),
                "image" if len<=5*1024*1024=>{
                    images+=1; if images>4{return Err("Attach at most 4 images.".into());}
                    let bytes:Vec<u8>=self.connection.query_row("SELECT payload FROM attachment_assets WHERE id=?1 AND length(payload)<=5242880",[id],|r|r.get(0)).map_err(|e|e.to_string())?;
                    if bytes.len()!=len || image_type(&bytes)?!=mime {return Err("The saved image failed validation.".into());}
                    (AttachmentKind::Image,AttachmentData::Image {media_type:mime.clone(),bytes})
                }
                _=>return Err("The saved attachment has an invalid type.".into())
            };
            result.push(ResolvedAttachment {reference:AttachmentRef {id:id.clone(),name,kind,media_type:mime,byte_length:len,text_chars:chars,warnings:serde_json::from_str(&warnings).map_err(|_|"Invalid attachment warnings.")?},data});
        }
        Ok(result)
    }
}
