import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import Icon from "./Icon";
import { folderIcons, folderTrail, isFolderIcon } from "./workspace";
import type { Chat, Folder, FolderIcon } from "./workspace";

const chatDragType = "application/x-tnia-chat";
const icons = Object.keys(folderIcons).filter(isFolderIcon);
let handledNewFolderRequest = 0;

type FolderEdit =
  | { kind: "create"; parentId: string | null }
  | { kind: "edit"; folder: Folder }
  | { kind: "delete"; folder: Folder };

type Props = {
  folders: Folder[];
  chats: Chat[];
  selectedFolder: string | null;
  selectedChat: string | null;
  collapsed: string[];
  ready: boolean;
  newFolderRequest: number;
  onToggle: (id: string) => void;
  onNewChat: (folderId: string | null) => void;
  onOpenChat: (chat: Chat) => void;
  onCreate: (folder: Pick<Folder, "name" | "icon" | "parentId">) => void;
  onRename: (id: string, changes: Pick<Folder, "name" | "icon">) => void;
  onDelete: (id: string) => void;
  onMoveChat: (id: string, folderId: string | null) => void;
};

function groupByFolder<T>(items: T[], key: (item: T) => string | null) {
  const groups = new Map<string | null, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export default function ChatFolders(props: Props) {
  const foldersByParent = createMemo(() => groupByFolder(props.folders, (item) => item.parentId));
  const chatsByFolder = createMemo(() => groupByFolder(props.chats, (item) => item.folderId));
  const indexedFolders = createMemo(() => new Map(props.folders.map((folder) => [folder.id, folder])));
  const [edit, setEdit] = createSignal<FolderEdit | null>(null);
  const [name, setName] = createSignal("");
  const [icon, setIcon] = createSignal<FolderIcon>("folder");
  const [moving, setMoving] = createSignal<Chat | null>(null);
  const [destination, setDestination] = createSignal("");
  const [dragged, setDragged] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null | undefined>();
  const editingParent = () => {
    const action = edit();
    return action?.kind === "create" && action.parentId ? indexedFolders().get(action.parentId) : undefined;
  };
  const deleting = () => {
    const action = edit();
    return action?.kind === "delete" ? action.folder : undefined;
  };
  let folderDialog!: HTMLDialogElement;
  let moveDialog!: HTMLDialogElement;
  let nameInput!: HTMLInputElement;
  let movedChatId: string | undefined;

  function editFolder(action: Exclude<FolderEdit, { kind: "delete" }>) {
    setEdit(action);
    setName(action.kind === "edit" ? action.folder.name : "");
    setIcon(action.kind === "edit" ? action.folder.icon : "folder");
    if (!folderDialog.open) folderDialog.showModal();
    nameInput.focus({ preventScroll: true });
    nameInput.select();
  }

  createEffect(() => {
    const request = props.newFolderRequest;
    if (request > handledNewFolderRequest && props.ready) {
      handledNewFolderRequest = request;
      editFolder({ kind: "create", parentId: null });
    }
  });

  function saveFolder(event: SubmitEvent) {
    event.preventDefault();
    const action = edit();
    if (action?.kind === "delete") {
      props.onDelete(action.folder.id);
      folderDialog.close();
      return;
    }
    const changes = { name: name().trim(), icon: icon() };
    if (!action || !changes.name) return;
    if (action.kind === "create") props.onCreate({ ...changes, parentId: action.parentId });
    else props.onRename(action.folder.id, changes);
    folderDialog.close();
  }

  function moveChat(item: Chat) {
    setMoving(item);
    setDestination(item.folderId ?? "");
    moveDialog.showModal();
  }

  function saveMove(event: SubmitEvent) {
    event.preventDefault();
    const item = moving();
    if (!item) return;
    movedChatId = item.id;
    props.onMoveChat(item.id, destination() || null);
    moveDialog.close();
  }

  function focusMovedChat() {
    if (moveDialog.open) return;
    setMoving(null);
    if (movedChatId === undefined) return;
    document.getElementById(`chat-row-${movedChatId}`)?.focus();
    movedChatId = undefined;
  }

  function finishDrag() {
    setDragged(null);
    setDropTarget(undefined);
  }

  function allowDrop(event: DragEvent, id: string | null) {
    if (!dragged() || !event.dataTransfer?.types.includes(chatDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(id);
  }

  function leaveDrop(event: DragEvent, id: string | null) {
    const target = event.currentTarget;
    if (dropTarget() === id && target instanceof Node
      && (!(event.relatedTarget instanceof Node) || !target.contains(event.relatedTarget))) {
      setDropTarget(undefined);
    }
  }

  function dropChat(event: DragEvent, id: string | null) {
    const chatId = dragged();
    if (!chatId || event.dataTransfer?.getData(chatDragType) !== chatId) return;
    event.preventDefault();
    props.onMoveChat(chatId, id);
    finishDrag();
  }

  function ChatRows(propsForRows: { folderId: string | null }) {
    return <For each={chatsByFolder().get(propsForRows.folderId)}>{(item) =>
      <li class="chat-tree-row" classList={{ "current-row": props.selectedChat === item.id }}>
        <button class="nav-item" id={`chat-row-${item.id}`}
          aria-current={props.selectedChat === item.id ? "page" : undefined} title={item.title}
          draggable={props.ready} onClick={() => props.onOpenChat(item)}
          onDragStart={(event) => {
            if (!event.dataTransfer) return;
            event.dataTransfer.setData(chatDragType, item.id);
            event.dataTransfer.effectAllowed = "move";
            setDragged(item.id);
          }}
          onDragEnd={finishDrag}>
          <Icon name="chat" /><span>{item.title}</span>
        </button>
        <button class="icon-button tree-options" aria-label={`Move chat: ${item.title}`} title="Move chat"
          disabled={!props.ready} onClick={() => moveChat(item)}><Icon name="more" /></button>
      </li>
    }</For>;
  }

  function FolderRows(propsForRows: { parentId: string | null }) {
    return <For each={foldersByParent().get(propsForRows.parentId)}>{(item) => {
      const expanded = () => !props.collapsed.includes(item.id);
      const currentFolder = () => props.selectedFolder === item.id;
      const currentDraft = () => currentFolder() && !props.selectedChat;
      return (
        <li>
          <div class="chat-tree-row" classList={{
            "drop-target": dropTarget() === item.id,
            "current-row": currentDraft(),
            "current-folder": currentFolder() && !currentDraft(),
          }}
            onDragOver={(event) => allowDrop(event, item.id)}
            onDragLeave={(event) => leaveDrop(event, item.id)}
            onDrop={(event) => dropChat(event, item.id)}>
            <button class="icon-button folder-toggle" classList={{ expanded: expanded() }}
              aria-label={`${expanded() ? "Collapse" : "Expand"} ${item.name}`}
              aria-expanded={expanded()} onClick={() => props.onToggle(item.id)}><Icon name="chevron" /></button>
            <button class="nav-item" aria-current={currentDraft() ? "location" : undefined}
              title={item.name} onClick={() => props.onNewChat(item.id)}><Icon name={item.icon} /><span>{item.name}</span></button>
            <button class="icon-button tree-options" aria-label={`New chat in ${item.name}`} title="New chat in project"
              disabled={!props.ready} onClick={() => props.onNewChat(item.id)}><Icon name="plus" /></button>
            <button class="icon-button tree-options" aria-label={`Edit project: ${item.name}`} title="Edit project"
              disabled={!props.ready} onClick={() => editFolder({ kind: "edit", folder: item })}><Icon name="more" /></button>
          </div>
          <Show when={expanded()}>
            <ul class="chat-tree nested" role="list" aria-label={`Contents of ${item.name}`}>
              <FolderRows parentId={item.id} />
              <ChatRows folderId={item.id} />
            </ul>
          </Show>
        </li>
      );
    }}</For>;
  }

  return (
    <>
      <section class="sidebar-section">
        <div class="section-heading">
          <span>Projects</span>
          <button class="icon-button" title="New project" aria-label="New project" disabled={!props.ready}
            onClick={() => editFolder({ kind: "create", parentId: null })}><Icon name="plus" /></button>
        </div>
        <Show when={props.folders.length} fallback={<p>No projects yet</p>}>
          <ul class="chat-tree" role="list" aria-label="Projects"><FolderRows parentId={null} /></ul>
        </Show>
      </section>
      <section class="sidebar-section unfiled-chats" classList={{ "drop-target": dropTarget() === null }}
        onDragOver={(event) => allowDrop(event, null)}
        onDragLeave={(event) => leaveDrop(event, null)}
        onDrop={(event) => dropChat(event, null)}>
        <div class="section-heading">
          <span>Chats</span>
          <button class="icon-button" title="New Chat" aria-label="New chat outside projects" disabled={!props.ready}
            onClick={() => props.onNewChat(null)}><Icon name="plus" /></button>
        </div>
        <Show when={chatsByFolder().get(null)?.length} fallback={<p>No chats</p>}>
          <ul class="chat-tree" role="list" aria-label="Chats"><ChatRows folderId={null} /></ul>
        </Show>
      </section>

      <dialog class="modal folder-dialog" ref={folderDialog} aria-labelledby="folder-dialog-title">
        <div class="modal-header">
          <div>
            <h2 id="folder-dialog-title">{deleting() ? "Delete project?" : edit()?.kind === "edit" ? "Edit project" : editingParent() ? "New subproject" : "New project"}</h2>
            <Show when={editingParent()}>{(parent) => <p>Inside {parent().name}</p>}</Show>
          </div>
          <button class="icon-button" type="button" aria-label="Close project editor"
            onClick={() => folderDialog.close()}><Icon name="close" /></button>
        </div>
        <form onSubmit={saveFolder}>
          <Show when={deleting()} fallback={
            <>
              <div class="modal-body">
                <label class="field"><span>Project name</span>
                  <input ref={nameInput} type="text" autofocus value={name()} maxlength={100} required
                    onInput={(event) => setName(event.currentTarget.value)} />
                </label>
                <fieldset class="folder-icons">
                  <legend>Project icon</legend>
                  <For each={icons}>{(choice) =>
                    <button class="icon-button" type="button" title={folderIcons[choice]} aria-label={folderIcons[choice]}
                      aria-pressed={icon() === choice} onClick={() => setIcon(choice)}><Icon name={choice} /></button>
                  }</For>
                </fieldset>
              </div>
              <div class="modal-footer">
                <Show when={edit()?.kind === "edit"}>
                  <button class="secondary-button folder-delete" type="button" onClick={() => {
                    const action = edit();
                    if (action?.kind === "edit") setEdit({ kind: "delete", folder: action.folder });
                  }}>Delete project</button>
                  <button class="secondary-button" type="button" onClick={() => {
                    const action = edit();
                    if (action?.kind === "edit") editFolder({ kind: "create", parentId: action.folder.id });
                  }}>New subproject</button>
                </Show>
                <button class="primary-button" type="submit" disabled={!name().trim()}>
                  {edit()?.kind === "edit" ? "Save project" : "Create project"}
                </button>
              </div>
            </>
          }>
            {(folder) => <>
              <div class="modal-body folder-confirm">
                <p>Delete <strong>{folder().name}</strong>? Its chats and subprojects will move up one level.</p>
                <p>Any unsent new-chat draft in this project will be discarded.</p>
              </div>
              <div class="modal-footer">
                <button class="secondary-button" type="button"
                  ref={(button) => queueMicrotask(() => { if (button.isConnected) button.focus(); })}
                  onClick={() => editFolder({ kind: "edit", folder: folder() })}>Cancel</button>
                <button class="primary-button folder-delete-confirm" type="submit">Delete project</button>
              </div>
            </>}
          </Show>
        </form>
      </dialog>

      <dialog class="modal folder-dialog" ref={moveDialog} aria-labelledby="move-dialog-title" onClose={focusMovedChat}>
        <div class="modal-header">
          <div><h2 id="move-dialog-title">Move chat</h2><p>{moving()?.title}</p></div>
          <button class="icon-button" type="button" aria-label="Close move dialog"
            onClick={() => moveDialog.close()}><Icon name="close" /></button>
        </div>
        <form onSubmit={saveMove}>
          <div class="modal-body">
            <label class="field"><span>Destination</span>
              <select value={destination()} onChange={(event) => setDestination(event.currentTarget.value)}>
                <option value="">Chats</option>
                <For each={moving() ? props.folders : []}>{(item) =>
                  <option value={item.id} selected={destination() === item.id}>{folderTrail(indexedFolders(), item.id).map((folder) => folder.name).join(" / ")}</option>
                }</For>
              </select>
            </label>
          </div>
          <div class="modal-footer">
            <button class="primary-button" type="submit" disabled={destination() === (moving()?.folderId ?? "")}>Move chat</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
