// Native macOS AppKit overlay for Wing's edge chat, notch status, and completion chime.
// Compiled as Objective-C with ARC (-fobjc-arc -fblocks) and linked against Cocoa.
//
// Rust contract:
//   wing_snapshot(const char *json)  - called on the main thread with a DesktopSnapshot JSON object.
//   wing_action(const char *json)    - implemented in Rust; called with DesktopAction JSON objects.

#import <Cocoa/Cocoa.h>
#import <Carbon/Carbon.h>
#import <WebKit/WebKit.h>

#if !__has_feature(objc_arc)
#error "wing_panels.m must be compiled with Objective-C ARC (-fobjc-arc)."
#endif

extern void wing_action(const char *json);

static NSString *const kWingDockHandlePositionKey = @"WingDockHandlePosition";
static const CGFloat kWingDockHandleDragThreshold = 4.0;

static CGFloat WingStoredDockHandlePosition(void) {
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    id value = [defaults objectForKey:kWingDockHandlePositionKey];
    if (![value isKindOfClass:[NSNumber class]]) return 0.5;
    double position = [defaults doubleForKey:kWingDockHandlePositionKey];
    if (!isfinite(position)) return 0.5;
    return (CGFloat)MIN(1.0, MAX(0.0, position));
}

#pragma mark - Helpers

static NSFont *WingCodeFont(CGFloat size, NSFontWeight weight) {
    if (@available(macOS 10.15, *)) {
        return [NSFont monospacedSystemFontOfSize:size weight:weight];
    }
    return [NSFont userFixedPitchFontOfSize:size] ?: [NSFont systemFontOfSize:size];
}

static NSColor *WingRGBA(CGFloat r, CGFloat g, CGFloat b, CGFloat a) {
    return [NSColor colorWithSRGBRed:r green:g blue:b alpha:a];
}

static NSColor *WingWhite(CGFloat white, CGFloat alpha) {
    return WingRGBA(white, white, white, alpha);
}

static void WingGetComponents(NSColor *color, CGFloat *r, CGFloat *g, CGFloat *b, CGFloat *a) {
    NSColor *srgb = [color colorUsingColorSpace:[NSColorSpace sRGBColorSpace]];
    if (!srgb) {
        srgb = WingWhite(1.0, 1.0);
    }
    CGFloat rr = 1.0, gg = 1.0, bb = 1.0, aa = 1.0;
    [srgb getRed:&rr green:&gg blue:&bb alpha:&aa];
    if (r) *r = rr;
    if (g) *g = gg;
    if (b) *b = bb;
    if (a) *a = aa;
}

static NSColor *WingBlend(NSColor *from, NSColor *to, CGFloat amount) {
    CGFloat fr = 0, fg = 0, fb = 0, fa = 1;
    CGFloat tr = 0, tg = 0, tb = 0, ta = 1;
    WingGetComponents(from, &fr, &fg, &fb, &fa);
    WingGetComponents(to, &tr, &tg, &tb, &ta);
    amount = MAX(0.0, MIN(1.0, amount));
    return WingRGBA(fr + (tr - fr) * amount, fg + (tg - fg) * amount,
                    fb + (tb - fb) * amount, fa + (ta - fa) * amount);
}

static CGFloat WingLuminance(NSColor *color) {
    CGFloat r = 0, g = 0, b = 0, a = 1;
    WingGetComponents(color, &r, &g, &b, &a);
    r = (r <= 0.04045) ? (r / 12.92) : powf((float)((r + 0.055) / 1.055), 2.4f);
    g = (g <= 0.04045) ? (g / 12.92) : powf((float)((g + 0.055) / 1.055), 2.4f);
    b = (b <= 0.04045) ? (b / 12.92) : powf((float)((b + 0.055) / 1.055), 2.4f);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

static NSColor *WingInkForAccent(NSColor *accent) {
    // Mirrors the frontend's accentInk: readable ink for content placed on the accent.
    return WingLuminance(accent) > 0.18 ? WingWhite(0.031, 1.0) : WingWhite(1.0, 1.0);
}

static NSColor *WingWarningColor(void) {
    return WingRGBA(0.96, 0.72, 0.41, 1.0);
}

// Palette tokens mirrored from Wing's main window (see src/App.css).
// Edge and Quake share a single AppKit panel on the main thread.
static NSDictionary<NSString *, NSColor *> *WingPalette;
static NSString *WingSchemeID;

static NSColor *WingCanvasColor(void) {
    if (WingPalette[@"background"]) return WingPalette[@"background"];
    return WingRGBA(0.070588, 0.070588, 0.070588, 1.0); // #121212
}

static NSColor *WingUserBubbleColor(void) {
    if (WingPalette[@"bubble"]) return WingPalette[@"bubble"];
    return WingRGBA(0.164706, 0.164706, 0.164706, 1.0); // #2a2a2a
}

static NSColor *WingStrongTextColor(void) {
    if (WingPalette[@"strong"]) return WingPalette[@"strong"];
    return WingRGBA(0.964706, 0.964706, 0.964706, 1.0); // #f6f6f6
}

static NSColor *WingBodyTextColor(void) {
    if (WingPalette[@"foreground"]) return WingPalette[@"foreground"];
    return WingRGBA(0.823529, 0.823529, 0.823529, 1.0); // #d2d2d2
}

static NSColor *WingMutedTextColor(void) {
    if (WingPalette[@"muted"]) return WingPalette[@"muted"];
    return WingRGBA(0.603922, 0.603922, 0.603922, 1.0); // #9a9a9a
}

static NSColor *WingNoticeTextColor(void) {
    if (WingPalette[@"notice"]) return WingPalette[@"notice"];
    return WingRGBA(0.847059, 0.764706, 0.647059, 1.0); // #d8c3a5
}

static NSColor *WingNoticeLabelColor(void) {
    if (WingPalette[@"notice"]) return WingPalette[@"notice"];
    return WingRGBA(0.788235, 0.643137, 0.435294, 1.0); // #c9a46f
}

static NSColor *WingSuccessColor(void) {
    return WingRGBA(0.188, 0.82, 0.345, 1.0);
}

static NSColor *WingAccentFromHex(NSString *hex) {
    NSColor *fallback = WingRGBA(0.259, 0.522, 0.957, 1.0); // #4285f4
    if (![hex isKindOfClass:[NSString class]]) return fallback;
    NSString *text = [[hex stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] lowercaseString];
    if ([text hasPrefix:@"#"]) text = [text substringFromIndex:1];
    if (text.length == 3) {
        unichar c0 = [text characterAtIndex:0];
        unichar c1 = [text characterAtIndex:1];
        unichar c2 = [text characterAtIndex:2];
        text = [NSString stringWithFormat:@"%C%C%C%C%C%C", c0, c0, c1, c1, c2, c2];
    }
    if (text.length < 6) return fallback;
    NSString *prefix = [text substringToIndex:6];
    NSScanner *scanner = [NSScanner scannerWithString:prefix];
    unsigned int value = 0;
    if (![scanner scanHexInt:&value] || scanner.scanLocation != 6) return fallback;
    return WingRGBA(((value >> 16) & 0xFF) / 255.0,
                    ((value >> 8) & 0xFF) / 255.0,
                    (value & 0xFF) / 255.0, 1.0);
}

static NSImage *WingSymbolImage(NSString *name, CGFloat pointSize, NSFontWeight weight) {
    if (@available(macOS 11.0, *)) {
        NSImage *image = [NSImage imageWithSystemSymbolName:name accessibilityDescription:nil];
        if (!image) return nil;
        NSImageSymbolConfiguration *config = [NSImageSymbolConfiguration configurationWithPointSize:pointSize weight:weight];
        NSImage *configured = [image imageWithSymbolConfiguration:config];
        if (configured) configured.template = YES;
        return configured ?: image;
    }
    return nil;
}

static NSString *WingProviderName(NSString *provider) {
    if (![provider isKindOfClass:[NSString class]] || provider.length == 0) return @"Wing";
    if ([provider isEqualToString:@"codex"]) return @"Codex";
    if ([provider isEqualToString:@"claude"]) return @"Claude Code";
    if ([provider isEqualToString:@"antigravity"]) return @"Antigravity";
    if ([provider isEqualToString:@"opencode"]) return @"OpenCode";
    return [provider capitalizedString];
}

static BOOL WingJSONBool(NSDictionary *dictionary, NSString *key, BOOL fallback) {
    id value = dictionary[key];
    if ([value isKindOfClass:[NSNumber class]]) return [(NSNumber *)value boolValue];
    return fallback;
}

static NSString *WingJSONString(NSDictionary *dictionary, NSString *key, NSString *fallback) {
    id value = dictionary[key];
    if ([value isKindOfClass:[NSString class]]) return [(NSString *)value copy];
    return fallback;
}

static NSInteger WingJSONInteger(NSDictionary *dictionary, NSString *key, NSInteger fallback) {
    id value = dictionary[key];
    if ([value isKindOfClass:[NSNumber class]]) return [(NSNumber *)value integerValue];
    return fallback;
}

static long long WingJSONLongLong(NSDictionary *dictionary, NSString *key, long long fallback) {
    id value = dictionary[key];
    if ([value isKindOfClass:[NSNumber class]]) return [(NSNumber *)value longLongValue];
    return fallback;
}

static NSTextField *WingMakeLabel(NSFont *font, NSColor *color) {
    NSTextField *label = [[NSTextField alloc] initWithFrame:NSZeroRect];
    label.editable = NO;
    label.selectable = NO;
    label.bordered = NO;
    label.drawsBackground = NO;
    label.focusRingType = NSFocusRingTypeNone;
    label.font = font;
    label.textColor = color;
    label.lineBreakMode = NSLineBreakByTruncatingTail;
    label.refusesFirstResponder = YES;
    ((NSTextFieldCell *)label.cell).truncatesLastVisibleLine = YES;
    return label;
}

static void WingConfigurePanel(NSPanel *panel, NSWindowLevel level, BOOL hasShadow, BOOL ignoresMouse) {
    panel.level = level;
    panel.opaque = NO;
    panel.backgroundColor = [NSColor clearColor];
    panel.hasShadow = hasShadow;
    panel.hidesOnDeactivate = NO;
    panel.releasedWhenClosed = NO;
    panel.movable = NO;
    panel.movableByWindowBackground = NO;
    panel.ignoresMouseEvents = ignoresMouse;
    panel.canHide = NO;
    panel.restorable = NO;
    panel.excludedFromWindowsMenu = YES;
    panel.collectionBehavior = (NSWindowCollectionBehaviorCanJoinAllSpaces
                                | NSWindowCollectionBehaviorFullScreenAuxiliary
                                | NSWindowCollectionBehaviorStationary
                                | NSWindowCollectionBehaviorIgnoresCycle);
    if (@available(macOS 13.0, *)) {
        panel.collectionBehavior |= NSWindowCollectionBehaviorCanJoinAllApplications;
    }
    if (@available(macOS 10.14, *)) {
        panel.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    }
    panel.animationBehavior = NSWindowAnimationBehaviorNone;
    panel.acceptsMouseMovedEvents = NO;
    panel.becomesKeyOnlyIfNeeded = NO;
    panel.worksWhenModal = YES;
}

#pragma mark - Models

@interface WingChatMessage : NSObject
@property (nonatomic, copy, readonly) NSString *role;
@property (nonatomic, copy, readonly) NSString *text;
+ (instancetype)messageWithRole:(NSString *)role text:(NSString *)text;
- (BOOL)isEqualToMessage:(WingChatMessage *)other;
@end

@implementation WingChatMessage
- (instancetype)initWithRole:(NSString *)role text:(NSString *)text {
    self = [super init];
    if (self) {
        _role = [role copy] ?: @"assistant";
        _text = [text copy] ?: @"";
    }
    return self;
}
+ (instancetype)messageWithRole:(NSString *)role text:(NSString *)text {
    return [[self alloc] initWithRole:role text:text];
}
- (BOOL)isEqualToMessage:(WingChatMessage *)other {
    return other != nil && [self.role isEqualToString:other.role] && [self.text isEqualToString:other.text];
}
@end

@interface WingDraftImage : NSObject
@property (nonatomic, copy) NSString *name;
@property (nonatomic, copy) NSString *mime;
@property (nonatomic, strong) NSData *data;
@property (nonatomic, strong) NSImage *previewImage;
@property (nonatomic, assign, readonly) NSUInteger byteLength;
+ (instancetype)imageWithName:(NSString *)name mime:(NSString *)mime data:(NSData *)data;
@end

@implementation WingDraftImage
+ (instancetype)imageWithName:(NSString *)name mime:(NSString *)mime data:(NSData *)data {
    WingDraftImage *image = [[self alloc] init];
    if (image) {
        image.name = [name copy] ?: @"image.png";
        image.mime = [mime copy] ?: @"image/png";
        image.data = [data copy] ?: [NSData data];
        image.previewImage = [[NSImage alloc] initWithData:image.data];
    }
    return image;
}
- (NSUInteger)byteLength {
    return self.data.length;
}
@end

@interface WingPendingSend : NSObject
@property (nonatomic, copy) NSString *token;
@property (nonatomic, copy) NSString *text;
@property (nonatomic, copy) NSString *originalText;
@property (nonatomic, copy) NSString *active;
@property (nonatomic, copy) NSArray<WingDraftImage *> *images;
@property (nonatomic, assign) NSTimeInterval createdAt;
@end
@implementation WingPendingSend
@end

@interface WingChatItem : NSObject
@property (nonatomic, copy, readonly) NSString *id;
@property (nonatomic, copy, readonly) NSString *title;
@property (nonatomic, copy, readonly) NSString *project;
@property (nonatomic, copy, readonly) NSString *provider;
@property (nonatomic, assign, readonly) BOOL running;
+ (instancetype)itemWithDictionary:(NSDictionary *)dictionary;
@end

@implementation WingChatItem
- (instancetype)initWithID:(NSString *)identifier title:(NSString *)title project:(NSString *)project provider:(NSString *)provider running:(BOOL)running {
    self = [super init];
    if (self) {
        _id = [identifier copy];
        _title = [title copy];
        _project = [project copy];
        _provider = [provider copy];
        _running = running;
    }
    return self;
}
+ (instancetype)itemWithDictionary:(NSDictionary *)dictionary {
    if (![dictionary isKindOfClass:[NSDictionary class]]) return nil;
    id identifier = dictionary[@"id"];
    if (![identifier isKindOfClass:[NSString class]] || [(NSString *)identifier length] == 0) return nil;
    NSString *title = WingJSONString(dictionary, @"title", @"Untitled chat");
    if (title.length == 0) title = @"Untitled chat";
    return [[self alloc] initWithID:(NSString *)identifier
                              title:title
                            project:WingJSONString(dictionary, @"project", @"")
                           provider:WingJSONString(dictionary, @"provider", @"")
                            running:WingJSONBool(dictionary, @"running", NO)];
}
@end

@interface WingSnapshot : NSObject
@property (nonatomic, assign) BOOL dock;
@property (nonatomic, copy) NSString *dockSide;
@property (nonatomic, assign) BOOL notch;
@property (nonatomic, assign) BOOL chime;
@property (nonatomic, copy) NSString *active;
@property (nonatomic, copy) NSString *title;
@property (nonatomic, copy) NSString *provider;
@property (nonatomic, copy) NSArray<WingChatMessage *> *messages;
@property (nonatomic, copy) NSArray<WingChatItem *> *chats;
@property (nonatomic, assign) BOOL hasChats;
@property (nonatomic, assign) NSInteger running;
@property (nonatomic, assign) BOOL busy;
@property (nonatomic, copy) NSString *blocked;
@property (nonatomic, assign) long long completion;
@property (nonatomic, copy) NSString *accent;
@property (nonatomic, copy) NSString *ack;
@property (nonatomic, copy) NSString *imageError;
@property (nonatomic, copy) NSDictionary<NSString *, NSString *> *palette;
@property (nonatomic, copy) NSDictionary *pickers;
+ (instancetype)snapshotFromJSON:(NSString *)json;
@end

@implementation WingSnapshot
- (instancetype)init {
    self = [super init];
    if (self) {
        _dock = YES;
        _dockSide = @"right";
        _notch = YES;
        _chime = YES;
        _active = @"";
        _title = @"New chat";
        _provider = @"";
        _messages = @[];
        _chats = @[];
        _hasChats = NO;
        _running = 0;
        _busy = NO;
        _blocked = @"";
        _completion = 0;
        _accent = @"#4285f4";
        _ack = @"";
        _imageError = @"";
    }
    return self;
}
+ (instancetype)snapshotFromJSON:(NSString *)json {
    if (![json isKindOfClass:[NSString class]] || json.length == 0) return nil;
    NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
    if (!data) return nil;
    NSError *error = nil;
    id object = [NSJSONSerialization JSONObjectWithData:data options:0 error:&error];
    if (![object isKindOfClass:[NSDictionary class]]) return nil;
    NSDictionary *dictionary = (NSDictionary *)object;
    WingSnapshot *snapshot = [[self alloc] init];
    snapshot.dock = WingJSONBool(dictionary, @"dock", YES);
    NSString *rawDockSide = [WingJSONString(dictionary, @"dockSide", @"right") lowercaseString];
    snapshot.dockSide = [rawDockSide isEqualToString:@"left"] ? @"left" : @"right";
    snapshot.notch = WingJSONBool(dictionary, @"notch", YES);
    snapshot.chime = WingJSONBool(dictionary, @"chime", YES);
    snapshot.active = WingJSONString(dictionary, @"active", @"");
    snapshot.title = WingJSONString(dictionary, @"title", @"New chat");
    snapshot.provider = WingJSONString(dictionary, @"provider", @"");
    snapshot.running = MAX((NSInteger)0, WingJSONInteger(dictionary, @"running", 0));
    snapshot.busy = WingJSONBool(dictionary, @"busy", NO);
    snapshot.blocked = WingJSONString(dictionary, @"blocked", @"");
    snapshot.completion = MAX((long long)0, WingJSONLongLong(dictionary, @"completion", 0));
    snapshot.accent = WingJSONString(dictionary, @"accent", @"#4285f4");
    snapshot.ack = WingJSONString(dictionary, @"ack", @"");
    snapshot.imageError = WingJSONString(dictionary, @"imageError", @"");
    if ([dictionary[@"palette"] isKindOfClass:NSDictionary.class]) snapshot.palette = dictionary[@"palette"];
    if ([dictionary[@"pickers"] isKindOfClass:NSDictionary.class]) snapshot.pickers = dictionary[@"pickers"];
    id rawMessages = dictionary[@"messages"];
    if ([rawMessages isKindOfClass:[NSArray class]]) {
        NSMutableArray<WingChatMessage *> *messages = [NSMutableArray array];
        for (id entry in (NSArray *)rawMessages) {
            if (![entry isKindOfClass:[NSDictionary class]]) continue;
            NSDictionary *message = (NSDictionary *)entry;
            id role = message[@"role"];
            id text = message[@"text"];
            if (![role isKindOfClass:[NSString class]] || ![text isKindOfClass:[NSString class]]) continue;
            if ([(NSString *)role length] == 0) continue;
            [messages addObject:[WingChatMessage messageWithRole:(NSString *)role text:(NSString *)text]];
        }
        snapshot.messages = [messages copy];
    }
    id rawChats = dictionary[@"chats"];
    if ([rawChats isKindOfClass:[NSArray class]]) {
        snapshot.hasChats = YES;
        NSMutableArray<WingChatItem *> *chats = [NSMutableArray array];
        for (id entry in (NSArray *)rawChats) {
            WingChatItem *item = [WingChatItem itemWithDictionary:entry];
            if (item) [chats addObject:item];
        }
        snapshot.chats = [chats copy];
    }
    return snapshot;
}
@end

#pragma mark - Brand mark

@interface WingLogoView : NSView
@end

@implementation WingLogoView
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 1.0 || height <= 1.0) return;
    CGFloat scale = MIN(width, height) / 256.0;

    [NSGraphicsContext saveGraphicsState];
    NSAffineTransform *transform = [NSAffineTransform transform];
    [transform translateXBy:(width - 256.0 * scale) * 0.5 yBy:(height - 256.0 * scale) * 0.5];
    [transform scaleBy:scale];
    [transform concat];

    // Rounded ink tile from the Wing app mark.
    NSRect tileRect = NSMakeRect(10.0, 10.0, 236.0, 236.0);
    NSBezierPath *tile = [NSBezierPath bezierPathWithRoundedRect:tileRect xRadius:54.0 yRadius:54.0];
    NSGradient *ink = [[NSGradient alloc] initWithStartingColor:WingRGBA(0.133, 0.173, 0.286, 1.0)
                                                      endingColor:WingRGBA(0.043, 0.063, 0.129, 1.0)];
    [ink drawInBezierPath:tile angle:-55.0];
    tile.lineWidth = 5.0;
    [WingRGBA(0.286, 0.322, 0.424, 1.0) setStroke];
    [tile stroke];

    // Blue under-feather.
    NSBezierPath *feather = [NSBezierPath bezierPath];
    [feather moveToPoint:NSMakePoint(50.0, 89.0)];
    [feather lineToPoint:NSMakePoint(112.0, 96.0)];
    [feather lineToPoint:NSMakePoint(138.0, 132.0)];
    [feather lineToPoint:NSMakePoint(102.0, 152.0)];
    [feather closePath];
    [WingRGBA(0.51, 0.624, 0.929, 1.0) setFill];
    [feather fill];

    // Pale paper wing.
    NSBezierPath *paper = [NSBezierPath bezierPath];
    [paper moveToPoint:NSMakePoint(102.0, 152.0)];
    [paper lineToPoint:NSMakePoint(44.0, 89.0)];
    [paper curveToPoint:NSMakePoint(49.0, 82.0) controlPoint1:NSMakePoint(37.0, 81.0) controlPoint2:NSMakePoint(37.0, 81.0)];
    [paper lineToPoint:NSMakePoint(99.0, 86.0)];
    [paper curveToPoint:NSMakePoint(113.0, 98.0) controlPoint1:NSMakePoint(109.0, 86.0) controlPoint2:NSMakePoint(109.0, 87.0)];
    [paper lineToPoint:NSMakePoint(126.0, 134.0)];
    [paper closePath];
    NSGradient *paperInk = [[NSGradient alloc] initWithStartingColor:WingRGBA(1.0, 1.0, 1.0, 1.0)
                                                           endingColor:WingRGBA(0.788, 0.871, 1.0, 1.0)];
    [paperInk drawInBezierPath:paper angle:-45.0];

    // Deep blue folded feather.
    NSBezierPath *fold = [NSBezierPath bezierPath];
    [fold moveToPoint:NSMakePoint(94.0, 190.0)];
    [fold lineToPoint:NSMakePoint(138.0, 129.0)];
    [fold lineToPoint:NSMakePoint(179.0, 121.0)];
    [fold lineToPoint:NSMakePoint(141.0, 180.0)];
    [fold curveToPoint:NSMakePoint(126.0, 189.0) controlPoint1:NSMakePoint(136.0, 188.0) controlPoint2:NSMakePoint(136.0, 188.0)];
    [fold closePath];
    [WingRGBA(0.224, 0.267, 0.769, 1.0) setFill];
    [fold fill];

    // Main gradient wing.
    NSBezierPath *wing = [NSBezierPath bezierPath];
    [wing moveToPoint:NSMakePoint(58.0, 194.0)];
    [wing lineToPoint:NSMakePoint(151.0, 84.0)];
    [wing curveToPoint:NSMakePoint(167.0, 74.0) controlPoint1:NSMakePoint(157.0, 77.0) controlPoint2:NSMakePoint(157.0, 77.0)];
    [wing lineToPoint:NSMakePoint(213.0, 61.0)];
    [wing curveToPoint:NSMakePoint(216.0, 66.0) controlPoint1:NSMakePoint(221.0, 59.0) controlPoint2:NSMakePoint(221.0, 59.0)];
    [wing lineToPoint:NSMakePoint(140.0, 179.0)];
    [wing curveToPoint:NSMakePoint(125.0, 188.0) controlPoint1:NSMakePoint(135.0, 187.0) controlPoint2:NSMakePoint(135.0, 187.0)];
    [wing lineToPoint:NSMakePoint(61.0, 198.0)];
    [wing curveToPoint:NSMakePoint(58.0, 194.0) controlPoint1:NSMakePoint(54.0, 199.0) controlPoint2:NSMakePoint(54.0, 199.0)];
    [wing closePath];
    NSGradient *wingInk = [[NSGradient alloc] initWithColors:@[
        WingRGBA(0.529, 0.835, 1.0, 1.0),
        WingRGBA(0.341, 0.541, 1.0, 1.0),
        WingRGBA(0.388, 0.337, 0.98, 1.0)
    ]];
    [wingInk drawInBezierPath:wing angle:-55.0];

    // Translucent upper wing highlight.
    NSBezierPath *highlight = [NSBezierPath bezierPath];
    [highlight moveToPoint:NSMakePoint(58.0, 194.0)];
    [highlight lineToPoint:NSMakePoint(151.0, 84.0)];
    [highlight curveToPoint:NSMakePoint(167.0, 74.0) controlPoint1:NSMakePoint(157.0, 77.0) controlPoint2:NSMakePoint(157.0, 77.0)];
    [highlight lineToPoint:NSMakePoint(213.0, 61.0)];
    [highlight curveToPoint:NSMakePoint(216.0, 66.0) controlPoint1:NSMakePoint(221.0, 59.0) controlPoint2:NSMakePoint(221.0, 59.0)];
    [highlight closePath];
    [WingRGBA(0.694, 0.918, 1.0, 0.52) setFill];
    [highlight fill];

    [NSGraphicsContext restoreGraphicsState];
}
@end

#pragma mark - Edge handle

// The folded Wing bird geometry comes from public/wing.svg and branding/fold.png.
static void WingDrawFoldBird(NSRect rect, NSColor *primary, NSColor *secondary) {
    if (rect.size.width <= 1.0 || rect.size.height <= 1.0) return;
    const CGFloat sourceX = 44.0;
    const CGFloat sourceY = 61.0;
    const CGFloat sourceW = 175.0;
    const CGFloat sourceH = 138.0;
    CGFloat scale = MIN(rect.size.width / sourceW, rect.size.height / sourceH);
    CGFloat drawW = sourceW * scale;
    CGFloat drawH = sourceH * scale;
    CGFloat offsetX = rect.origin.x + (rect.size.width - drawW) * 0.5;
    CGFloat offsetY = rect.origin.y + (rect.size.height - drawH) * 0.5;

    [NSGraphicsContext saveGraphicsState];
    NSAffineTransform *transform = [NSAffineTransform transform];
    [transform translateXBy:(offsetX - sourceX * scale) yBy:(offsetY + drawH + sourceY * scale)];
    [transform scaleXBy:scale yBy:-scale];
    [transform concat];

    NSBezierPath *feather = [NSBezierPath bezierPath];
    [feather moveToPoint:NSMakePoint(50.0, 89.0)];
    [feather lineToPoint:NSMakePoint(112.0, 96.0)];
    [feather lineToPoint:NSMakePoint(138.0, 132.0)];
    [feather lineToPoint:NSMakePoint(102.0, 152.0)];
    [feather closePath];
    [[secondary colorWithAlphaComponent:0.62] setFill];
    [feather fill];

    NSBezierPath *paper = [NSBezierPath bezierPath];
    [paper moveToPoint:NSMakePoint(102.0, 152.0)];
    [paper lineToPoint:NSMakePoint(44.0, 89.0)];
    [paper curveToPoint:NSMakePoint(49.0, 82.0) controlPoint1:NSMakePoint(37.0, 81.0) controlPoint2:NSMakePoint(37.0, 81.0)];
    [paper lineToPoint:NSMakePoint(99.0, 86.0)];
    [paper curveToPoint:NSMakePoint(113.0, 98.0) controlPoint1:NSMakePoint(109.0, 86.0) controlPoint2:NSMakePoint(109.0, 87.0)];
    [paper lineToPoint:NSMakePoint(126.0, 134.0)];
    [paper closePath];
    [[secondary colorWithAlphaComponent:0.92] setFill];
    [paper fill];

    NSBezierPath *fold = [NSBezierPath bezierPath];
    [fold moveToPoint:NSMakePoint(94.0, 190.0)];
    [fold lineToPoint:NSMakePoint(138.0, 129.0)];
    [fold lineToPoint:NSMakePoint(179.0, 121.0)];
    [fold lineToPoint:NSMakePoint(141.0, 180.0)];
    [fold curveToPoint:NSMakePoint(126.0, 189.0) controlPoint1:NSMakePoint(136.0, 188.0) controlPoint2:NSMakePoint(136.0, 188.0)];
    [fold closePath];
    [[primary colorWithAlphaComponent:0.72] setFill];
    [fold fill];

    NSBezierPath *wing = [NSBezierPath bezierPath];
    [wing moveToPoint:NSMakePoint(58.0, 194.0)];
    [wing lineToPoint:NSMakePoint(151.0, 84.0)];
    [wing curveToPoint:NSMakePoint(167.0, 74.0) controlPoint1:NSMakePoint(157.0, 77.0) controlPoint2:NSMakePoint(157.0, 77.0)];
    [wing lineToPoint:NSMakePoint(213.0, 61.0)];
    [wing curveToPoint:NSMakePoint(216.0, 66.0) controlPoint1:NSMakePoint(221.0, 59.0) controlPoint2:NSMakePoint(221.0, 59.0)];
    [wing lineToPoint:NSMakePoint(140.0, 179.0)];
    [wing curveToPoint:NSMakePoint(125.0, 188.0) controlPoint1:NSMakePoint(135.0, 187.0) controlPoint2:NSMakePoint(135.0, 187.0)];
    [wing lineToPoint:NSMakePoint(61.0, 198.0)];
    [wing curveToPoint:NSMakePoint(58.0, 194.0) controlPoint1:NSMakePoint(54.0, 199.0) controlPoint2:NSMakePoint(54.0, 199.0)];
    [wing closePath];
    [primary setFill];
    [wing fill];

    [NSGraphicsContext restoreGraphicsState];
}

// A tab flush with the active screen edge, rounded only along its inner side.
static NSBezierPath *WingEdgeTabPath(NSRect rect, CGFloat radius, BOOL onLeftEdge) {
    radius = MIN(radius, MIN(rect.size.width, rect.size.height * 0.5));
    NSBezierPath *path = [NSBezierPath bezierPath];
    if (onLeftEdge) {
        [path moveToPoint:NSMakePoint(NSMinX(rect), NSMaxY(rect))];
        [path lineToPoint:NSMakePoint(NSMinX(rect), NSMinY(rect))];
        [path lineToPoint:NSMakePoint(NSMaxX(rect) - radius, NSMinY(rect))];
        [path curveToPoint:NSMakePoint(NSMaxX(rect), NSMinY(rect) + radius)
             controlPoint1:NSMakePoint(NSMaxX(rect) - radius * 0.45, NSMinY(rect))
             controlPoint2:NSMakePoint(NSMaxX(rect), NSMinY(rect) + radius * 0.45)];
        [path lineToPoint:NSMakePoint(NSMaxX(rect), NSMaxY(rect) - radius)];
        [path curveToPoint:NSMakePoint(NSMaxX(rect) - radius, NSMaxY(rect))
             controlPoint1:NSMakePoint(NSMaxX(rect), NSMaxY(rect) - radius * 0.45)
             controlPoint2:NSMakePoint(NSMaxX(rect) - radius * 0.45, NSMaxY(rect))];
        [path closePath];
        return path;
    }
    [path moveToPoint:NSMakePoint(NSMaxX(rect), NSMaxY(rect))];
    [path lineToPoint:NSMakePoint(NSMaxX(rect), NSMinY(rect))];
    [path lineToPoint:NSMakePoint(NSMinX(rect) + radius, NSMinY(rect))];
    [path curveToPoint:NSMakePoint(NSMinX(rect), NSMinY(rect) + radius)
         controlPoint1:NSMakePoint(NSMinX(rect) + radius * 0.45, NSMinY(rect))
         controlPoint2:NSMakePoint(NSMinX(rect), NSMinY(rect) + radius * 0.45)];
    [path lineToPoint:NSMakePoint(NSMinX(rect), NSMaxY(rect) - radius)];
    [path curveToPoint:NSMakePoint(NSMinX(rect) + radius, NSMaxY(rect))
         controlPoint1:NSMakePoint(NSMinX(rect), NSMaxY(rect) - radius * 0.45)
         controlPoint2:NSMakePoint(NSMinX(rect) + radius * 0.45, NSMaxY(rect))];
    [path closePath];
    return path;
}

typedef NS_ENUM(NSInteger, WingHandleMode) {
    WingHandleModeIdle = 0,
    WingHandleModeActive,
    WingHandleModeWorking,
    WingHandleModeComplete
};

@interface WingEdgeHandleView : NSView
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, assign) WingHandleMode mode;
@property (nonatomic, assign) CGFloat spinnerAngle;
@property (nonatomic, assign, getter=isHovered) BOOL hovered;
@property (nonatomic, assign) BOOL dockOnLeft;
@property (nonatomic, assign, getter=isDragging) BOOL dragging;
@property (nonatomic, copy) void (^onClick)(void);
@property (nonatomic, copy) void (^onHoverChanged)(BOOL inside);
@property (nonatomic, copy) void (^onPressBegan)(void);
@property (nonatomic, copy) void (^onDragBegan)(void);
@property (nonatomic, copy) void (^onDragMoved)(CGFloat deltaY);
@property (nonatomic, copy) void (^onDragEnded)(void);
@end

@interface WingEdgeHandleView ()
@property (nonatomic, strong) NSTrackingArea *hoverTrackingArea;
@property (nonatomic, assign) NSPoint mouseDownScreenPoint;
@property (nonatomic, assign, getter=isInteracting) BOOL interacting;
@end

@implementation WingEdgeHandleView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _mode = WingHandleModeIdle;
        _spinnerAngle = 0.0;
        _dockOnLeft = NO;
        _dragging = NO;
        _interacting = NO;
        [self setAccessibilityElement:YES];
        [self setAccessibilityRole:NSAccessibilityButtonRole];
        [self setAccessibilityLabel:@"Wing chat"];
        [self setAccessibilityHelp:@"Show or hide the floating Wing chat"];
        self.toolTip = nil;
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)updateTrackingAreas {
    [super updateTrackingAreas];
    if (self.hoverTrackingArea) [self removeTrackingArea:self.hoverTrackingArea];
    self.hoverTrackingArea = [[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:(NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect)
                                                            owner:self
                                                         userInfo:nil];
    [self addTrackingArea:self.hoverTrackingArea];
}
- (void)resetCursorRects {
    [super resetCursorRects];
    NSCursor *cursor = self.dragging ? [NSCursor closedHandCursor] : [NSCursor pointingHandCursor];
    [self addCursorRect:self.bounds cursor:cursor];
}
- (void)setDockOnLeft:(BOOL)dockOnLeft {
    if (_dockOnLeft == dockOnLeft) return;
    _dockOnLeft = dockOnLeft;
    [self setNeedsDisplay:YES];
}
- (void)setMode:(WingHandleMode)mode {
    if (_mode == mode) return;
    _mode = mode;
    [self setNeedsDisplay:YES];
}
- (void)setSpinnerAngle:(CGFloat)spinnerAngle {
    if (fabs(_spinnerAngle - spinnerAngle) < 0.01) return;
    _spinnerAngle = spinnerAngle;
    [self setNeedsDisplay:YES];
}
- (void)setHovered:(BOOL)hovered {
    if (_hovered == hovered) return;
    _hovered = hovered;
    [self setNeedsDisplay:YES];
}
- (void)mouseEntered:(NSEvent *)event {
    [super mouseEntered:event];
    if (self.interacting || self.dragging) return;
    self.hovered = YES;
    if (self.onHoverChanged) self.onHoverChanged(YES);
}
- (void)mouseExited:(NSEvent *)event {
    [super mouseExited:event];
    if (self.interacting || self.dragging) return;
    self.hovered = NO;
    if (self.onHoverChanged) self.onHoverChanged(NO);
}
- (void)mouseDown:(NSEvent *)event {
    self.mouseDownScreenPoint = [self.window convertPointToScreen:event.locationInWindow];
    self.interacting = YES;
    self.dragging = NO;
    if (self.onPressBegan) self.onPressBegan();
}
- (void)mouseDragged:(NSEvent *)event {
    (void)event;
    NSPoint current = [NSEvent mouseLocation];
    CGFloat dx = current.x - self.mouseDownScreenPoint.x;
    CGFloat dy = current.y - self.mouseDownScreenPoint.y;
    if (!self.dragging) {
        if (hypot(dx, dy) <= kWingDockHandleDragThreshold) return;
        self.dragging = YES;
        self.hovered = YES;
        if (self.window) [self.window invalidateCursorRectsForView:self];
        if (self.onDragBegan) self.onDragBegan();
    }
    if (self.onDragMoved) self.onDragMoved(dy);
}
- (void)mouseUp:(NSEvent *)event {
    if (!self.interacting) return;
    // Include the release position even when AppKit coalesces a quick drag.
    [self mouseDragged:event];
    NSPoint current = [NSEvent mouseLocation];
    BOOL wasDragging = self.dragging;
    self.interacting = NO;
    self.dragging = NO;
    if (self.window) [self.window invalidateCursorRectsForView:self];
    if (wasDragging) {
        if (self.onDragEnded) self.onDragEnded();
    } else {
        if (self.onClick) self.onClick();
    }
    // Tracking enter/exit events were ignored during the interaction; settle hover once at the end.
    BOOL inside = self.window && NSPointInRect(current, self.window.frame);
    BOOL wasHovered = self.hovered;
    self.hovered = inside;
    if (!inside && wasHovered && self.onHoverChanged) self.onHoverChanged(NO);
}
- (BOOL)accessibilityPerformPress {
    if (self.onClick) {
        self.onClick();
        return YES;
    }
    return NO;
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 2.0 || height <= 2.0) return;

    // Quiet by default, extending a few points inward on hover.
    BOOL onLeft = self.dockOnLeft;
    CGFloat reveal = self.hovered ? 0.0 : 4.0;
    NSRect tabRect = onLeft
        ? NSMakeRect(0.0, 0.0, width - reveal, height)
        : NSMakeRect(reveal, 0.0, width - reveal, height);
    NSBezierPath *tab = WingEdgeTabPath(tabRect, 12.0, onLeft);

    NSColor *baseFill = self.hovered
        ? WingRGBA(0.125, 0.125, 0.125, 0.94)
        : WingRGBA(0.078, 0.078, 0.078, 0.90);

    [NSGraphicsContext saveGraphicsState];
    NSShadow *shadow = [[NSShadow alloc] init];
    shadow.shadowColor = WingWhite(0.0, 0.36);
    shadow.shadowBlurRadius = 7.0;
    shadow.shadowOffset = NSMakeSize(onLeft ? 2.0 : -2.0, 0.0);
    [shadow set];
    [baseFill setFill];
    [tab fill];
    [NSGraphicsContext restoreGraphicsState];

    // Second pass keeps the flat translucent fill even without the shadow.
    [baseFill setFill];
    [tab fill];

    BOOL working = self.mode == WingHandleModeWorking;
    BOOL complete = self.mode == WingHandleModeComplete;
    NSColor *accent = self.accentColor ?: WingRGBA(0.259, 0.522, 0.957, 1.0);

    NSBezierPath *border = WingEdgeTabPath(NSInsetRect(tabRect, 0.5, 0.5), 11.5, onLeft);
    border.lineWidth = 1.0;
    NSColor *borderColor = WingWhite(1.0, self.hovered ? 0.21 : 0.11);
    if (working) {
        borderColor = WingBlend(borderColor, accent, 0.36);
    } else if (complete) {
        borderColor = WingBlend(borderColor, WingSuccessColor(), 0.44);
    }
    [borderColor setStroke];
    [border stroke];

    CGFloat centerX = NSMidX(tabRect);
    CGFloat centerY = height * 0.5;

    if (working || complete) {
        CGFloat ringRadius = 11.0;
        NSPoint ringCenter = NSMakePoint(centerX, centerY);
        if (working) {
            NSBezierPath *track = [NSBezierPath bezierPath];
            [track appendBezierPathWithArcWithCenter:ringCenter radius:ringRadius startAngle:0.0 endAngle:360.0 clockwise:NO];
            track.lineWidth = 1.5;
            [WingWhite(1.0, 0.12) setStroke];
            [track stroke];

            NSBezierPath *arc = [NSBezierPath bezierPath];
            [arc appendBezierPathWithArcWithCenter:ringCenter radius:ringRadius
                                        startAngle:self.spinnerAngle endAngle:self.spinnerAngle + 248.0 clockwise:NO];
            arc.lineWidth = 2.0;
            arc.lineCapStyle = NSLineCapStyleRound;
            [WingBlend(accent, WingWhite(1.0, 1.0), 0.14) setStroke];
            [arc stroke];
        } else {
            NSBezierPath *ring = [NSBezierPath bezierPath];
            [ring appendBezierPathWithArcWithCenter:ringCenter radius:ringRadius startAngle:0.0 endAngle:360.0 clockwise:NO];
            ring.lineWidth = 1.6;
            [[WingSuccessColor() colorWithAlphaComponent:0.52] setStroke];
            [ring stroke];
        }
    }

    CGFloat birdWidth = (working || complete) ? 17.0 : 19.0;
    CGFloat birdHeight = birdWidth * 138.0 / 175.0;
    NSRect birdRect = NSMakeRect(round(centerX - birdWidth * 0.5),
                                 round(centerY - birdHeight * 0.5),
                                 birdWidth, birdHeight);
    NSColor *primary;
    NSColor *secondary;
    if (working) {
        primary = WingBlend(accent, WingWhite(1.0, 1.0), 0.58);
        secondary = WingBlend(accent, WingWhite(1.0, 1.0), 0.34);
    } else if (complete) {
        primary = WingBlend(WingSuccessColor(), WingWhite(1.0, 1.0), 0.32);
        secondary = WingBlend(WingSuccessColor(), WingWhite(1.0, 1.0), 0.10);
    } else if (self.hovered) {
        primary = WingWhite(1.0, 0.97);
        secondary = WingWhite(1.0, 0.78);
    } else if (self.mode == WingHandleModeActive) {
        primary = WingWhite(1.0, 0.90);
        secondary = WingWhite(1.0, 0.66);
    } else {
        primary = WingWhite(1.0, 0.62);
        secondary = WingWhite(1.0, 0.42);
    }
    if (onLeft) {
        [NSGraphicsContext saveGraphicsState];
        CGFloat mirrorX = NSMidX(birdRect);
        NSAffineTransform *mirror = [NSAffineTransform transform];
        [mirror translateXBy:mirrorX yBy:0.0];
        [mirror scaleXBy:-1.0 yBy:1.0];
        [mirror translateXBy:-mirrorX yBy:0.0];
        [mirror concat];
        WingDrawFoldBird(birdRect, primary, secondary);
        [NSGraphicsContext restoreGraphicsState];
    } else {
        WingDrawFoldBird(birdRect, primary, secondary);
    }

    if (complete) {
        CGFloat badgeRadius = 5.0;
        CGFloat badgeX = onLeft
            ? MAX(NSMinX(tabRect) + badgeRadius + 2.0, centerX - 8.0)
            : MIN(NSMaxX(tabRect) - badgeRadius - 2.0, centerX + 8.0);
        CGFloat badgeY = centerY - 8.5;
        NSPoint badgeCenter = NSMakePoint(badgeX, badgeY);
        NSRect badgeRect = NSMakeRect(badgeX - badgeRadius, badgeY - badgeRadius,
                                      badgeRadius * 2.0, badgeRadius * 2.0);
        NSBezierPath *halo = [NSBezierPath bezierPathWithOvalInRect:NSInsetRect(badgeRect, -1.4, -1.4)];
        [baseFill setFill];
        [halo fill];
        [WingSuccessColor() setFill];
        [[NSBezierPath bezierPathWithOvalInRect:badgeRect] fill];

        NSBezierPath *check = [NSBezierPath bezierPath];
        [check moveToPoint:NSMakePoint(badgeCenter.x - 2.4, badgeCenter.y + 0.1)];
        [check lineToPoint:NSMakePoint(badgeCenter.x - 0.7, badgeCenter.y - 1.7)];
        [check lineToPoint:NSMakePoint(badgeCenter.x + 2.5, badgeCenter.y + 1.9)];
        check.lineWidth = 1.4;
        check.lineCapStyle = NSLineCapStyleRound;
        check.lineJoinStyle = NSLineJoinStyleRound;
        [WingWhite(1.0, 0.98) setStroke];
        [check stroke];
    }
}
@end

#pragma mark - Notch status

typedef NS_ENUM(NSInteger, WingNotchMode) {
    WingNotchModeHidden = 0,
    WingNotchModeRunning,
    WingNotchModeComplete
};

@interface WingNotchView : NSView
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, assign) WingNotchMode mode;
@property (nonatomic, assign) NSInteger runningCount;
@property (nonatomic, assign) CGFloat spinnerAngle;
@property (nonatomic, assign) CGFloat leftFlankWidth;
@property (nonatomic, assign) CGFloat rightFlankWidth;
@property (nonatomic, assign) CGFloat menuHeight;
@end

@implementation WingNotchView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _leftFlankWidth = 70.0;
        _rightFlankWidth = 70.0;
        _menuHeight = 38.0;
        _runningCount = 0;
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return NO; }
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 2.0 || height <= 2.0) return;

    // Black capsule that hugs the top edge and rounds only along the bottom flanks.
    CGFloat radius = MIN(12.0, height * 0.34);
    NSBezierPath *capsule = [NSBezierPath bezierPath];
    [capsule moveToPoint:NSMakePoint(0.0, height)];
    [capsule lineToPoint:NSMakePoint(width, height)];
    [capsule lineToPoint:NSMakePoint(width, radius)];
    [capsule curveToPoint:NSMakePoint(width - radius, 0.0)
         controlPoint1:NSMakePoint(width, radius * 0.45)
         controlPoint2:NSMakePoint(width - radius * 0.45, 0.0)];
    [capsule lineToPoint:NSMakePoint(radius, 0.0)];
    [capsule curveToPoint:NSMakePoint(0.0, radius)
         controlPoint1:NSMakePoint(radius * 0.45, 0.0)
         controlPoint2:NSMakePoint(0.0, radius * 0.45)];
    [capsule closePath];
    [WingRGBA(0.0, 0.0, 0.0, 1.0) setFill];
    [capsule fill];

    if (self.mode == WingNotchModeHidden) return;

    CGFloat contentCenterY = height - self.menuHeight * 0.5;
    contentCenterY = MIN(MAX(contentCenterY, 10.0), height - 9.0);
    CGFloat leftCenterX = MAX(12.0, self.leftFlankWidth * 0.5);
    CGFloat rightCenterX = width - MAX(12.0, self.rightFlankWidth * 0.5);

    if (self.mode == WingNotchModeRunning) {
        // Running icon: accent-tinted spinner on the left flank.
        NSBezierPath *track = [NSBezierPath bezierPath];
        [track appendBezierPathWithArcWithCenter:NSMakePoint(leftCenterX, contentCenterY)
                                           radius:6.4 startAngle:0.0 endAngle:360.0 clockwise:NO];
        track.lineWidth = 2.0;
        [WingWhite(1.0, 0.14) setStroke];
        [track stroke];

        NSBezierPath *spinner = [NSBezierPath bezierPath];
        [spinner appendBezierPathWithArcWithCenter:NSMakePoint(leftCenterX, contentCenterY)
                                             radius:6.4 startAngle:self.spinnerAngle endAngle:self.spinnerAngle + 255.0 clockwise:NO];
        spinner.lineWidth = 2.2;
        spinner.lineCapStyle = NSLineCapStyleRound;
        [self.accentColor setStroke];
        [spinner stroke];

        // Running count on the right flank.
        NSString *countText = self.runningCount > 99
            ? @"99+"
            : [NSString stringWithFormat:@"%ld", (long)MAX((NSInteger)1, self.runningCount)];
        NSDictionary<NSAttributedStringKey, id> *attributes = @{
            NSFontAttributeName: [NSFont monospacedDigitSystemFontOfSize:12.5 weight:NSFontWeightSemibold],
            NSForegroundColorAttributeName: WingWhite(0.98, 0.96)
        };
        NSSize size = [countText sizeWithAttributes:attributes];
        [countText drawAtPoint:NSMakePoint(round(rightCenterX - size.width * 0.5),
                                           round(contentCenterY - size.height * 0.5))
                withAttributes:attributes];
        return;
    }

    // Completion: green check on the left flank and "Complete" on the right flank.
    CGFloat checkRadius = 8.2;
    NSRect circleRect = NSMakeRect(leftCenterX - checkRadius, contentCenterY - checkRadius,
                                   checkRadius * 2.0, checkRadius * 2.0);
    [WingSuccessColor() setFill];
    [[NSBezierPath bezierPathWithOvalInRect:circleRect] fill];

    NSBezierPath *check = [NSBezierPath bezierPath];
    [check moveToPoint:NSMakePoint(leftCenterX - 3.6, contentCenterY + 0.1)];
    [check lineToPoint:NSMakePoint(leftCenterX - 0.9, contentCenterY - 3.0)];
    [check lineToPoint:NSMakePoint(leftCenterX + 4.1, contentCenterY + 3.3)];
    check.lineWidth = 1.9;
    check.lineCapStyle = NSLineCapStyleRound;
    check.lineJoinStyle = NSLineJoinStyleRound;
    [WingWhite(1.0, 0.98) setStroke];
    [check stroke];

    NSString *completeText = @"Complete";
    NSFont *font = [NSFont systemFontOfSize:11.5 weight:NSFontWeightSemibold];
    NSDictionary<NSAttributedStringKey, id> *attributes = @{
        NSFontAttributeName: font,
        NSForegroundColorAttributeName: WingWhite(1.0, 0.95)
    };
    NSSize textSize = [completeText sizeWithAttributes:attributes];
    if (textSize.width > self.rightFlankWidth - 8.0) {
        font = [NSFont systemFontOfSize:10.5 weight:NSFontWeightSemibold];
        attributes = @{
            NSFontAttributeName: font,
            NSForegroundColorAttributeName: WingWhite(1.0, 0.95)
        };
        textSize = [completeText sizeWithAttributes:attributes];
    }
    [completeText drawAtPoint:NSMakePoint(round(rightCenterX - textSize.width * 0.5),
                                          round(contentCenterY - textSize.height * 0.5))
               withAttributes:attributes];
}
@end

#pragma mark - Panels

@interface WingPassivePanel : NSPanel
@end
@implementation WingPassivePanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

@interface WingChatPanel : NSPanel
@property (nonatomic, copy) void (^onCancel)(void);
@property (nonatomic, copy) void (^onShowChats)(void);
@property (nonatomic, copy) BOOL (^onPasteImage)(void);
@property (nonatomic, copy) BOOL (^onKeyDown)(NSEvent *event);
@end
@implementation WingChatPanel
- (BOOL)canBecomeKeyWindow { return YES; }
- (BOOL)canBecomeMainWindow { return NO; }
- (BOOL)performKeyEquivalent:(NSEvent *)event {
    NSEventModifierFlags flags = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
    if (flags == NSEventModifierFlagCommand) {
        NSString *key = [event.charactersIgnoringModifiers lowercaseString];
        if ([key isEqualToString:@"k"] && self.onShowChats) {
            self.onShowChats();
            return YES;
        }
        if ([key isEqualToString:@"v"] && self.onPasteImage) {
            if (self.onPasteImage()) return YES;
        }
    }
    return [super performKeyEquivalent:event];
}
- (void)keyDown:(NSEvent *)event {
    if (self.onKeyDown && self.onKeyDown(event)) return;
    [super keyDown:event];
}
- (void)cancelOperation:(id)sender {
    if (self.onCancel) {
        self.onCancel();
    } else {
        [super cancelOperation:sender];
    }
}
@end

#pragma mark - Chat panel background

@interface WingChatScrollView : NSScrollView
@end

@implementation WingChatScrollView
- (NSScrollerStyle)scrollerStyle { return NSScrollerStyleOverlay; }
- (void)setScrollerStyle:(NSScrollerStyle)scrollerStyle {
    (void)scrollerStyle;
    [super setScrollerStyle:NSScrollerStyleOverlay];
}
- (void)tile {
    [super setScrollerStyle:NSScrollerStyleOverlay];
    [super tile];
}
- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];
    [super setScrollerStyle:NSScrollerStyleOverlay];
    [self tile];
}
@end

@interface WingOverlayScroller : NSScroller
@end

@implementation WingOverlayScroller
- (BOOL)isOpaque { return NO; }
- (void)drawKnobSlotInRect:(NSRect)slotRect highlight:(BOOL)highlight {
    (void)slotRect;
    (void)highlight;
}
- (void)drawArrow:(NSScrollerArrow)arrow highlight:(BOOL)highlight {
    (void)arrow;
    (void)highlight;
}
- (void)drawKnob {
    if (![self.superview isKindOfClass:[NSScrollView class]]) return;
    NSScrollView *scroll = (NSScrollView *)self.superview;
    CGFloat contentHeight = scroll.documentView.frame.size.height;
    CGFloat visibleHeight = scroll.contentView.bounds.size.height;
    if (contentHeight <= visibleHeight + 1.0) return;
    if (self.knobProportion <= 0.0 || self.knobProportion >= 0.999) return;
    NSRect knob = [self rectForPart:NSScrollerKnob];
    if (knob.size.height < 4.0) return;
    const CGFloat width = 4.0;
    NSRect bar = NSMakeRect(round(NSMidX(knob) - width * 0.5),
                            round(knob.origin.y + 2.0),
                            width,
                            MAX(18.0, round(knob.size.height - 4.0)));
    [WingWhite(1.0, 0.23) setFill];
    [[NSBezierPath bezierPathWithRoundedRect:bar xRadius:2.0 yRadius:2.0] fill];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    [self drawKnob];
}
@end

@interface WingChatRootView : NSView
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, assign) CGFloat headerLineY;
@property (nonatomic, assign) CGFloat footerLineY;
@property (nonatomic, copy) void (^onResize)(void);
@property (nonatomic, copy) void (^onMouseEntered)(void);
@property (nonatomic, copy) void (^onMouseExited)(void);
@end

@interface WingChatRootView ()
@property (nonatomic, strong) NSTrackingArea *hoverTrackingArea;
@end

@implementation WingChatRootView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _headerLineY = -1.0;
        _footerLineY = -1.0;
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)setFrameSize:(NSSize)newSize {
    NSSize oldSize = self.frame.size;
    [super setFrameSize:newSize];
    if (oldSize.width != newSize.width || oldSize.height != newSize.height) {
        if (self.onResize) self.onResize();
    }
}
- (void)setHeaderLineY:(CGFloat)headerLineY {
    if (_headerLineY == headerLineY) return;
    _headerLineY = headerLineY;
    [self setNeedsDisplay:YES];
}
- (void)setFooterLineY:(CGFloat)footerLineY {
    if (_footerLineY == footerLineY) return;
    _footerLineY = footerLineY;
    [self setNeedsDisplay:YES];
}
- (void)setAccentColor:(NSColor *)accentColor {
    if (_accentColor == accentColor || [_accentColor isEqual:accentColor]) return;
    _accentColor = accentColor;
    [self setNeedsDisplay:YES];
}
- (void)updateTrackingAreas {
    [super updateTrackingAreas];
    if (self.hoverTrackingArea) [self removeTrackingArea:self.hoverTrackingArea];
    self.hoverTrackingArea = [[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:(NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect)
                                                            owner:self
                                                         userInfo:nil];
    [self addTrackingArea:self.hoverTrackingArea];
}
- (void)mouseEntered:(NSEvent *)event {
    [super mouseEntered:event];
    if (self.onMouseEntered) self.onMouseEntered();
}
- (void)mouseExited:(NSEvent *)event {
    [super mouseExited:event];
    if (self.onMouseExited) self.onMouseExited();
}
- (void)drawHairlineAtY:(CGFloat)y width:(CGFloat)width {
    if (y < 0.0) return;
    CGFloat scale = self.window.backingScaleFactor > 0.0 ? self.window.backingScaleFactor : 2.0;
    CGFloat thickness = 1.0 / scale;
    NSRect line = NSMakeRect(0.0, floor(y * scale) / scale, width, thickness);
    [WingWhite(1.0, 0.07) setFill];
    NSRectFillUsingOperation(line, NSCompositingOperationSourceOver);
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect bounds = self.bounds;
    CGFloat width = bounds.size.width;
    CGFloat height = bounds.size.height;
    if (width <= 4.0 || height <= 4.0) return;

    NSRect roundedRect = NSInsetRect(bounds, 0.5, 0.5);
    NSBezierPath *shape = [NSBezierPath bezierPathWithRoundedRect:roundedRect xRadius:20.0 yRadius:20.0];

    [NSGraphicsContext saveGraphicsState];
    [shape addClip];

    // Match the workspace canvas.
    [WingCanvasColor() setFill];
    [shape fill];

    // Restrained neutral glass only in the header; no accent bloom or gradient wash.
    if (self.headerLineY > 0.0 && self.headerLineY < height - 1.0) {
        NSRect headerRect = NSMakeRect(0.0, self.headerLineY, width, height - self.headerLineY);
        NSGradient *headerGlass = [[NSGradient alloc] initWithStartingColor:WingWhite(1.0, 0.055)
                                                               endingColor:WingWhite(1.0, 0.018)];
        [headerGlass drawInRect:headerRect angle:-90.0];
    }

    [NSGraphicsContext restoreGraphicsState];

    shape.lineWidth = 1.0;
    [WingWhite(1.0, 0.085) setStroke];
    [shape stroke];

    [self drawHairlineAtY:self.headerLineY width:width];
    [self drawHairlineAtY:self.footerLineY width:width];
}
@end

#pragma mark - Buttons

@interface WingHoverButton : NSButton
@property (nonatomic, assign, getter=isHovered) BOOL hovered;
@property (nonatomic, assign) BOOL pressed;
@end

@interface WingHoverButton ()
@property (nonatomic, strong) NSTrackingArea *hoverTrackingArea;
@end

@implementation WingHoverButton
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        self.bordered = NO;
        self.focusRingType = NSFocusRingTypeNone;
        self.refusesFirstResponder = YES;
    }
    return self;
}
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)updateTrackingAreas {
    [super updateTrackingAreas];
    if (self.hoverTrackingArea) [self removeTrackingArea:self.hoverTrackingArea];
    self.hoverTrackingArea = [[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:(NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect)
                                                            owner:self
                                                         userInfo:nil];
    [self addTrackingArea:self.hoverTrackingArea];
}
- (void)setHovered:(BOOL)hovered {
    if (_hovered == hovered) return;
    _hovered = hovered;
    [self setNeedsDisplay:YES];
}
- (void)mouseEntered:(NSEvent *)event {
    [super mouseEntered:event];
    self.hovered = YES;
}
- (void)mouseExited:(NSEvent *)event {
    [super mouseExited:event];
    self.hovered = NO;
}
- (void)resetCursorRects {
    [super resetCursorRects];
    if (self.enabled) {
        [self addCursorRect:self.bounds cursor:[NSCursor pointingHandCursor]];
    }
}
@end

@interface WingIconButton : WingHoverButton
@property (nonatomic, copy) NSString *symbolName;
@property (nonatomic, copy) NSString *fallbackGlyph;
@property (nonatomic, strong) NSColor *tintColor;
- (void)setSymbolNamed:(NSString *)symbolName fallback:(NSString *)fallback;
- (void)setTintColor:(NSColor *)color;
@end

@implementation WingIconButton
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        self.imagePosition = NSImageOnly;
        self.imageScaling = NSImageScaleProportionallyDown;
        self.title = @"";
        self.tintColor = WingWhite(0.86, 0.92);
    }
    return self;
}
- (void)setSymbolNamed:(NSString *)symbolName fallback:(NSString *)fallback {
    self.symbolName = symbolName;
    self.fallbackGlyph = fallback;
    NSImage *image = WingSymbolImage(symbolName, 13.0, NSFontWeightMedium);
    if (image) {
        self.image = image;
        self.imagePosition = NSImageOnly;
        self.title = @"";
        if (@available(macOS 10.14, *)) self.contentTintColor = self.tintColor;
    } else {
        self.image = nil;
        self.imagePosition = NSNoImage;
        self.font = [NSFont systemFontOfSize:13.0 weight:NSFontWeightMedium];
        [self setTintColor:self.tintColor];
    }
    [self setNeedsDisplay:YES];
}
- (void)setTintColor:(NSColor *)color {
    _tintColor = color;
    if (@available(macOS 10.14, *)) self.contentTintColor = color;
    if (!self.image && self.fallbackGlyph.length > 0) {
        self.attributedTitle = [[NSAttributedString alloc] initWithString:self.fallbackGlyph attributes:@{
            NSFontAttributeName: [NSFont systemFontOfSize:13.0 weight:NSFontWeightMedium],
            NSForegroundColorAttributeName: color
        }];
    }
    [self setNeedsDisplay:YES];
}
- (void)drawRect:(NSRect)dirtyRect {
    // Quiet glass keys that sit comfortably in the header and switcher toolbar.
    NSRect rect = NSInsetRect(self.bounds, 0.5, 0.5);
    NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:rect xRadius:8.0 yRadius:8.0];
    NSColor *fill;
    if (self.pressed) {
        fill = WingWhite(1.0, 0.085);
    } else if (self.hovered) {
        fill = WingWhite(1.0, 0.105);
    } else {
        fill = WingWhite(1.0, 0.052);
    }
    [fill setFill];
    [path fill];
    NSColor *border = self.hovered ? WingWhite(1.0, 0.16) : WingWhite(1.0, 0.075);
    [border setStroke];
    path.lineWidth = 1.0;
    [path stroke];
    [super drawRect:dirtyRect];
}
- (void)mouseDown:(NSEvent *)event {
    self.pressed = YES;
    [self setNeedsDisplay:YES];
    [super mouseDown:event];
    self.pressed = NO;
    [self setNeedsDisplay:YES];
}
@end

typedef NS_ENUM(NSInteger, WingActionButtonStyle) {
    WingActionButtonStyleSend = 0,
    WingActionButtonStyleStop
};

@interface WingActionButton : WingHoverButton
@property (nonatomic, assign) WingActionButtonStyle style;
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, strong) NSColor *inkColor;
@end

@implementation WingActionButton
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _style = WingActionButtonStyleSend;
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _inkColor = WingWhite(1.0, 1.0);
    }
    return self;
}
- (void)setEnabled:(BOOL)enabled {
    [super setEnabled:enabled];
    [self setNeedsDisplay:YES];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 2.0 || height <= 2.0) return;

    NSRect circleRect = NSInsetRect(self.bounds, 1.0, 1.0);
    NSBezierPath *circle = [NSBezierPath bezierPathWithOvalInRect:circleRect];
    NSColor *fill = WingWhite(1.0, 0.065);
    NSColor *glyph = WingWhite(1.0, 0.30);

    if (self.style == WingActionButtonStyleStop) {
        if (self.enabled) {
            fill = WingRGBA(0.96, 0.27, 0.24, 1.0);
            if (self.hovered) fill = WingBlend(fill, WingWhite(1.0, 1.0), 0.14);
            if (self.pressed) fill = WingBlend(fill, WingWhite(0.0, 1.0), 0.12);
            glyph = WingWhite(1.0, 0.98);
        } else {
            fill = WingRGBA(0.96, 0.27, 0.24, 0.34);
            glyph = WingWhite(1.0, 0.52);
        }
        [fill setFill];
        [circle fill];
        if (!self.enabled) {
            [WingWhite(1.0, 0.08) setStroke];
            circle.lineWidth = 1.0;
            [circle stroke];
        }
        CGFloat centerX = width * 0.5;
        CGFloat centerY = height * 0.5;
        NSRect square = NSMakeRect(round(centerX - 5.0), round(centerY - 5.0), 10.0, 10.0);
        [glyph setFill];
        [[NSBezierPath bezierPathWithRoundedRect:square xRadius:2.2 yRadius:2.2] fill];
        return;
    }

    if (self.enabled) {
        fill = self.accentColor ?: WingRGBA(0.259, 0.522, 0.957, 1.0);
        if (self.hovered) fill = WingBlend(fill, WingWhite(1.0, 1.0), 0.14);
        if (self.pressed) fill = WingBlend(fill, WingWhite(0.0, 1.0), 0.10);
        glyph = self.inkColor ?: WingInkForAccent(fill);
        [fill setFill];
        [circle fill];
    } else {
        fill = WingWhite(1.0, 0.065);
        glyph = WingWhite(1.0, 0.30);
        [fill setFill];
        [circle fill];
        [WingWhite(1.0, 0.075) setStroke];
        circle.lineWidth = 1.0;
        [circle stroke];
    }

    // NSButton is flipped, so the arrow tip uses the smaller y coordinate.
    CGFloat centerX = width * 0.5;
    CGFloat centerY = height * 0.5;
    NSBezierPath *arrow = [NSBezierPath bezierPath];
    [arrow moveToPoint:NSMakePoint(centerX, centerY + 6.8)];
    [arrow lineToPoint:NSMakePoint(centerX, centerY - 7.0)];
    [arrow moveToPoint:NSMakePoint(centerX - 5.4, centerY - 1.6)];
    [arrow lineToPoint:NSMakePoint(centerX, centerY - 7.0)];
    [arrow lineToPoint:NSMakePoint(centerX + 5.4, centerY - 1.6)];
    arrow.lineWidth = 2.2;
    arrow.lineCapStyle = NSLineCapStyleRound;
    arrow.lineJoinStyle = NSLineJoinStyleRound;
    [glyph setStroke];
    [arrow stroke];
}
- (void)mouseDown:(NSEvent *)event {
    if (!self.enabled) return;
    self.pressed = YES;
    [self setNeedsDisplay:YES];
    [super mouseDown:event];
    self.pressed = NO;
    [self setNeedsDisplay:YES];
}
@end

@interface WingPillButton : WingHoverButton
@property (nonatomic, copy) NSString *titleText;
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, assign) BOOL focusable;
@property (nonatomic, assign, getter=isActive) BOOL active;
- (instancetype)initWithTitle:(NSString *)title;
- (CGFloat)desiredWidth;
@end

@implementation WingPillButton
- (instancetype)initWithTitle:(NSString *)title {
    self = [super initWithFrame:NSMakeRect(0.0, 0.0, 130.0, 28.0)];
    if (self) {
        _titleText = [title copy];
        self.title = _titleText ?: @"";
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        [self setAccessibilityLabel:@"Jump to latest messages"];
        self.toolTip = @"Jump to latest";
    }
    return self;
}
- (void)setAccentColor:(NSColor *)accentColor {
    if (_accentColor == accentColor || [_accentColor isEqual:accentColor]) return;
    _accentColor = accentColor;
    [self setNeedsDisplay:YES];
}
- (void)setActive:(BOOL)active {
    if (_active == active) return;
    _active = active;
    [self setNeedsDisplay:YES];
}
- (CGFloat)desiredWidth {
    NSString *text = self.titleText.length > 0 ? self.titleText : @"Jump to latest";
    NSDictionary<NSAttributedStringKey, id> *attributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:11.5 weight:NSFontWeightMedium]
    };
    NSSize size = [text sizeWithAttributes:attributes];
    return ceil(size.width) + 30.0;
}
- (BOOL)acceptsFirstResponder { return self.focusable; }
- (BOOL)becomeFirstResponder { [self setNeedsDisplay:YES]; return [super becomeFirstResponder]; }
- (BOOL)resignFirstResponder { [self setNeedsDisplay:YES]; return [super resignFirstResponder]; }
- (void)keyDown:(NSEvent *)event {
    if (self.focusable && (event.keyCode == 36 || event.keyCode == 49 || event.keyCode == 125)) {
        [self performClick:nil];
        return;
    }
    [super keyDown:event];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 2.0 || height <= 2.0) return;

    BOOL focused = self.focusable && self.window.firstResponder == self;
    BOOL active = self.active;
    NSRect roundedRect = NSInsetRect(self.bounds, 0.5, 0.5);
    NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:roundedRect xRadius:height * 0.5 yRadius:height * 0.5];
    NSColor *fill;
    if (self.pressed) {
        fill = WingRGBA(0.145, 0.145, 0.145, 0.97);
    } else if (self.hovered) {
        fill = WingRGBA(0.165, 0.165, 0.165, 0.97);
    } else if (active) {
        fill = WingRGBA(0.155, 0.155, 0.155, 0.97);
    } else {
        fill = WingRGBA(0.105, 0.105, 0.105, 0.96);
    }
    [fill setFill];
    [path fill];
    if (focused) {
        [[(self.accentColor ?: WingRGBA(0.259, 0.522, 0.957, 1.0)) colorWithAlphaComponent:0.62] setStroke];
    } else if (active) {
        [WingWhite(1.0, 0.21) setStroke];
    } else if (self.hovered) {
        [WingWhite(1.0, 0.17) setStroke];
    } else {
        [WingWhite(1.0, 0.09) setStroke];
    }
    path.lineWidth = focused ? 1.25 : 1.0;
    [path stroke];

    NSString *text = self.titleText.length > 0 ? self.titleText : @"Jump to latest";
    NSDictionary<NSAttributedStringKey, id> *attributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:11.5 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: WingWhite(self.hovered || active ? 0.97 : 0.90, 0.97)
    };
    NSSize textSize = [text sizeWithAttributes:attributes];
    CGFloat contentWidth = textSize.width + 4.0 + 7.0;
    CGFloat startX = round((width - contentWidth) * 0.5);
    CGFloat centerY = height * 0.5;

    [text drawAtPoint:NSMakePoint(startX, round(centerY - textSize.height * 0.5)) withAttributes:attributes];

    // NSButton is flipped, so a downward chevron uses the larger y coordinate at its vertex.
    // When the switcher is active the chevron turns upward.
    CGFloat chevronX = startX + textSize.width + 4.0;
    NSBezierPath *chevron = [NSBezierPath bezierPath];
    if (active) {
        [chevron moveToPoint:NSMakePoint(chevronX + 0.5, centerY + 2.0)];
        [chevron lineToPoint:NSMakePoint(chevronX + 3.5, centerY - 2.2)];
        [chevron lineToPoint:NSMakePoint(chevronX + 6.5, centerY + 2.0)];
    } else {
        [chevron moveToPoint:NSMakePoint(chevronX + 0.5, centerY - 2.2)];
        [chevron lineToPoint:NSMakePoint(chevronX + 3.5, centerY + 2.0)];
        [chevron lineToPoint:NSMakePoint(chevronX + 6.5, centerY - 2.2)];
    }
    chevron.lineWidth = 1.6;
    chevron.lineCapStyle = NSLineCapStyleRound;
    chevron.lineJoinStyle = NSLineJoinStyleRound;
    [WingWhite(1.0, self.hovered || active ? 0.86 : 0.62) setStroke];
    [chevron stroke];
}
- (void)mouseDown:(NSEvent *)event {
    if (!self.enabled) return;
    self.pressed = YES;
    [self setNeedsDisplay:YES];
    [super mouseDown:event];
    self.pressed = NO;
    [self setNeedsDisplay:YES];
}
@end

#pragma mark - Chat switcher

static NSColor *WingSwitcherAccent(NSColor *accent) {
    return accent ?: WingRGBA(0.259, 0.522, 0.957, 1.0);
}

static NSColor *WingProviderTint(NSString *provider, NSColor *accent) {
    NSString *key = [provider isKindOfClass:[NSString class]] ? provider.lowercaseString : @"";
    if ([key isEqualToString:@"codex"]) return WingRGBA(0.50, 0.86, 0.71, 1.0);
    if ([key isEqualToString:@"claude"]) return WingRGBA(0.96, 0.66, 0.47, 1.0);
    if ([key isEqualToString:@"antigravity"]) return WingRGBA(0.64, 0.68, 0.99, 1.0);
    if ([key isEqualToString:@"opencode"]) return WingRGBA(0.95, 0.78, 0.44, 1.0);
    return WingBlend(WingSwitcherAccent(accent), WingWhite(1.0, 1.0), 0.18);
}

static void WingDrawProviderGlyph(NSString *provider, NSRect rect, NSColor *tint) {
    NSString *key = [provider isKindOfClass:[NSString class]] ? provider.lowercaseString : @"";
    CGFloat cx = NSMidX(rect);
    CGFloat cy = NSMidY(rect);
    [tint setStroke];
    [tint setFill];

    if ([key isEqualToString:@"codex"]) {
        NSBezierPath *prompt = [NSBezierPath bezierPath];
        [prompt moveToPoint:NSMakePoint(cx - 4.4, cy - 3.4)];
        [prompt lineToPoint:NSMakePoint(cx - 1.0, cy)];
        [prompt lineToPoint:NSMakePoint(cx - 4.4, cy + 3.4)];
        [prompt moveToPoint:NSMakePoint(cx + 0.2, cy + 3.4)];
        [prompt lineToPoint:NSMakePoint(cx + 4.4, cy + 3.4)];
        prompt.lineWidth = 1.5;
        prompt.lineCapStyle = NSLineCapStyleRound;
        prompt.lineJoinStyle = NSLineJoinStyleRound;
        [prompt stroke];
        return;
    }

    if ([key isEqualToString:@"claude"]) {
        NSBezierPath *burst = [NSBezierPath bezierPath];
        for (NSInteger index = 0; index < 3; index++) {
            CGFloat angle = (CGFloat)index * (CGFloat)M_PI / 3.0 + (CGFloat)M_PI / 6.0;
            CGFloat dx = cos(angle) * 4.7;
            CGFloat dy = sin(angle) * 4.7;
            [burst moveToPoint:NSMakePoint(cx - dx, cy - dy)];
            [burst lineToPoint:NSMakePoint(cx + dx, cy + dy)];
        }
        burst.lineWidth = 1.45;
        burst.lineCapStyle = NSLineCapStyleRound;
        [burst stroke];
        return;
    }

    if ([key isEqualToString:@"antigravity"]) {
        NSBezierPath *orbit = [NSBezierPath bezierPathWithOvalInRect:NSMakeRect(cx - 5.0, cy - 2.0, 10.0, 4.0)];
        orbit.lineWidth = 1.15;
        [[tint colorWithAlphaComponent:0.78] setStroke];
        [orbit stroke];
        NSBezierPath *ring = [NSBezierPath bezierPathWithOvalInRect:NSMakeRect(cx - 4.2, cy - 4.2, 8.4, 8.4)];
        ring.lineWidth = 1.4;
        [tint setStroke];
        [ring stroke];
        [[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(cx - 1.55, cy - 1.55, 3.1, 3.1)] fill];
        return;
    }

    if ([key isEqualToString:@"opencode"]) {
        NSBezierPath *braces = [NSBezierPath bezierPath];
        [braces moveToPoint:NSMakePoint(cx - 2.0, cy - 4.0)];
        [braces curveToPoint:NSMakePoint(cx - 3.8, cy - 2.2)
               controlPoint1:NSMakePoint(cx - 3.8, cy - 4.0)
               controlPoint2:NSMakePoint(cx - 3.8, cy - 4.0)];
        [braces lineToPoint:NSMakePoint(cx - 3.8, cy - 1.0)];
        [braces curveToPoint:NSMakePoint(cx - 4.8, cy)
               controlPoint1:NSMakePoint(cx - 3.8, cy - 0.4)
               controlPoint2:NSMakePoint(cx - 4.3, cy)];
        [braces curveToPoint:NSMakePoint(cx - 3.8, cy + 1.0)
               controlPoint1:NSMakePoint(cx - 4.3, cy)
               controlPoint2:NSMakePoint(cx - 3.8, cy + 0.4)];
        [braces lineToPoint:NSMakePoint(cx - 3.8, cy + 2.2)];
        [braces curveToPoint:NSMakePoint(cx - 2.0, cy + 4.0)
               controlPoint1:NSMakePoint(cx - 3.8, cy + 4.0)
               controlPoint2:NSMakePoint(cx - 3.8, cy + 4.0)];
        [braces moveToPoint:NSMakePoint(cx + 2.0, cy - 4.0)];
        [braces curveToPoint:NSMakePoint(cx + 3.8, cy - 2.2)
               controlPoint1:NSMakePoint(cx + 3.8, cy - 4.0)
               controlPoint2:NSMakePoint(cx + 3.8, cy - 4.0)];
        [braces lineToPoint:NSMakePoint(cx + 3.8, cy - 1.0)];
        [braces curveToPoint:NSMakePoint(cx + 4.8, cy)
               controlPoint1:NSMakePoint(cx + 3.8, cy - 0.4)
               controlPoint2:NSMakePoint(cx + 4.3, cy)];
        [braces curveToPoint:NSMakePoint(cx + 3.8, cy + 1.0)
               controlPoint1:NSMakePoint(cx + 4.3, cy)
               controlPoint2:NSMakePoint(cx + 3.8, cy + 0.4)];
        [braces lineToPoint:NSMakePoint(cx + 3.8, cy + 2.2)];
        [braces curveToPoint:NSMakePoint(cx + 2.0, cy + 4.0)
               controlPoint1:NSMakePoint(cx + 3.8, cy + 4.0)
               controlPoint2:NSMakePoint(cx + 3.8, cy + 4.0)];
        braces.lineWidth = 1.4;
        braces.lineCapStyle = NSLineCapStyleRound;
        braces.lineJoinStyle = NSLineJoinStyleRound;
        [braces stroke];
        return;
    }

    NSBezierPath *bubble = [NSBezierPath bezierPathWithRoundedRect:NSMakeRect(cx - 4.6, cy - 4.0, 9.2, 7.4)
                                                          xRadius:3.0
                                                          yRadius:3.0];
    bubble.lineWidth = 1.45;
    [bubble stroke];
    NSBezierPath *tail = [NSBezierPath bezierPath];
    [tail moveToPoint:NSMakePoint(cx - 2.4, cy + 3.2)];
    [tail lineToPoint:NSMakePoint(cx - 3.4, cy + 5.0)];
    [tail lineToPoint:NSMakePoint(cx + 0.2, cy + 3.5)];
    tail.lineWidth = 1.4;
    tail.lineCapStyle = NSLineCapStyleRound;
    tail.lineJoinStyle = NSLineJoinStyleRound;
    [tail stroke];
}

static CGFloat WingDrawKeyHint(NSString *keyText, NSString *labelText, CGFloat x, CGFloat centerY) {
    NSDictionary<NSAttributedStringKey, id> *keyAttributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:10.0 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: WingWhite(0.90, 0.70)
    };
    NSSize keySize = [keyText sizeWithAttributes:keyAttributes];
    CGFloat keyWidth = MAX(18.0, ceil(keySize.width) + 9.0);
    CGFloat keyHeight = 18.0;
    NSRect keyRect = NSMakeRect(round(x), round(centerY - keyHeight * 0.5), keyWidth, keyHeight);
    NSBezierPath *keyPath = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(keyRect, 0.5, 0.5)
                                                            xRadius:4.5
                                                            yRadius:4.5];
    [WingWhite(1.0, 0.065) setFill];
    [keyPath fill];
    [WingWhite(1.0, 0.10) setStroke];
    keyPath.lineWidth = 1.0;
    [keyPath stroke];
    [keyText drawAtPoint:NSMakePoint(round(NSMidX(keyRect) - keySize.width * 0.5),
                                     round(NSMidY(keyRect) - keySize.height * 0.5))
          withAttributes:keyAttributes];

    NSDictionary<NSAttributedStringKey, id> *labelAttributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:10.5 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: WingWhite(1.0, 0.36)
    };
    NSSize labelSize = [labelText sizeWithAttributes:labelAttributes];
    CGFloat labelX = NSMaxX(keyRect) + 5.0;
    [labelText drawAtPoint:NSMakePoint(round(labelX), round(centerY - labelSize.height * 0.5))
            withAttributes:labelAttributes];
    return labelX + labelSize.width;
}

static NSArray<WingChatItem *> *WingFilterChats(NSArray<WingChatItem *> *chats, NSString *query) {
    NSArray<WingChatItem *> *source = chats ?: @[];
    NSString *trimmed = [query stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] ?: @"";
    if (trimmed.length == 0) return source;
    NSMutableArray<WingChatItem *> *result = [NSMutableArray array];
    NSStringCompareOptions options = (NSCaseInsensitiveSearch | NSDiacriticInsensitiveSearch);
    for (WingChatItem *chat in source) {
        NSString *title = chat.title ?: @"";
        NSString *project = chat.project ?: @"";
        NSString *provider = chat.provider ?: @"";
        NSString *providerName = WingProviderName(chat.provider);
        if ([title rangeOfString:trimmed options:options].location != NSNotFound ||
            [project rangeOfString:trimmed options:options].location != NSNotFound ||
            [providerName rangeOfString:trimmed options:options].location != NSNotFound ||
            [provider rangeOfString:trimmed options:options].location != NSNotFound) {
            [result addObject:chat];
        }
    }
    return [result copy];
}

@interface WingSwitcherGroup : NSObject
@property (nonatomic, copy) NSString *label;
@property (nonatomic, strong) NSMutableArray<WingChatItem *> *chats;
@end

@implementation WingSwitcherGroup
@end

@interface WingSwitcherListView : NSView
@end

@implementation WingSwitcherListView
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
@end

@interface WingSwitcherSectionHeaderView : NSView
@property (nonatomic, copy) NSString *labelText;
@end

@implementation WingSwitcherSectionHeaderView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _labelText = @"";
        [self setAccessibilityElement:YES];
        [self setAccessibilityRole:NSAccessibilityStaticTextRole];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (void)setLabelText:(NSString *)labelText {
    NSString *value = labelText ?: @"";
    if ([_labelText isEqualToString:value]) return;
    _labelText = [value copy];
    [self setAccessibilityLabel:_labelText];
    [self setNeedsDisplay:YES];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width < 10.0 || height < 8.0) return;

    NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
    paragraph.lineBreakMode = NSLineBreakByTruncatingTail;
    NSDictionary<NSAttributedStringKey, id> *attributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:10.5 weight:NSFontWeightSemibold],
        NSForegroundColorAttributeName: WingWhite(1.0, 0.40),
        NSKernAttributeName: @(0.45),
        NSParagraphStyleAttributeName: paragraph
    };
    NSSize natural = [self.labelText sizeWithAttributes:attributes];
    NSRect textRect = NSMakeRect(2.0, round((height - 14.0) * 0.5), MAX(0.0, width - 8.0), 14.0);
    [self.labelText drawInRect:textRect withAttributes:attributes];

    CGFloat lineStart = 2.0 + MIN(natural.width, MAX(0.0, width - 16.0)) + 10.0;
    if (lineStart < width - 8.0) {
        [WingWhite(1.0, 0.075) setFill];
        NSRectFillUsingOperation(NSMakeRect(lineStart, round(height * 0.5), width - lineStart - 2.0, 1.0),
                                 NSCompositingOperationSourceOver);
    }
}
@end

@interface WingSwitcherEmptyView : NSView
@property (nonatomic, copy) NSString *titleText;
@property (nonatomic, copy) NSString *messageText;
@end

@implementation WingSwitcherEmptyView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _titleText = @"";
        _messageText = @"";
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (void)setTitleText:(NSString *)titleText {
    NSString *value = titleText ?: @"";
    if ([_titleText isEqualToString:value]) return;
    _titleText = [value copy];
    [self updateAccessibilityLabel];
    [self setNeedsDisplay:YES];
}
- (void)setMessageText:(NSString *)messageText {
    NSString *value = messageText ?: @"";
    if ([_messageText isEqualToString:value]) return;
    _messageText = [value copy];
    [self updateAccessibilityLabel];
    [self setNeedsDisplay:YES];
}
- (void)updateAccessibilityLabel {
    [self setAccessibilityElement:YES];
    [self setAccessibilityRole:NSAccessibilityStaticTextRole];
    [self setAccessibilityLabel:(self.messageText.length > 0
                                   ? [NSString stringWithFormat:@"%@. %@", self.titleText, self.messageText]
                                   : self.titleText)];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width < 40.0 || height < 40.0) return;
    CGFloat centerX = width * 0.5;

    NSRect circleRect = NSMakeRect(round(centerX - 22.0), 32.0, 44.0, 44.0);
    NSBezierPath *circle = [NSBezierPath bezierPathWithOvalInRect:NSInsetRect(circleRect, 0.5, 0.5)];
    [WingWhite(1.0, 0.045) setFill];
    [circle fill];
    [WingWhite(1.0, 0.085) setStroke];
    circle.lineWidth = 1.0;
    [circle stroke];

    NSBezierPath *glass = [NSBezierPath bezierPathWithOvalInRect:NSMakeRect(centerX - 8.5, 43.0, 13.0, 13.0)];
    glass.lineWidth = 1.7;
    glass.lineCapStyle = NSLineCapStyleRound;
    [WingWhite(1.0, 0.46) setStroke];
    [glass stroke];
    NSBezierPath *handle = [NSBezierPath bezierPath];
    [handle moveToPoint:NSMakePoint(centerX + 3.2, 55.0)];
    [handle lineToPoint:NSMakePoint(centerX + 8.2, 60.0)];
    handle.lineWidth = 1.8;
    handle.lineCapStyle = NSLineCapStyleRound;
    [handle stroke];

    NSMutableParagraphStyle *titleParagraph = [[NSMutableParagraphStyle alloc] init];
    titleParagraph.alignment = NSTextAlignmentCenter;
    titleParagraph.lineBreakMode = NSLineBreakByTruncatingTail;
    NSDictionary<NSAttributedStringKey, id> *titleAttributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:14.0 weight:NSFontWeightSemibold],
        NSForegroundColorAttributeName: WingWhite(0.93, 0.95),
        NSParagraphStyleAttributeName: titleParagraph
    };
    [self.titleText drawInRect:NSMakeRect(0.0, 92.0, width, 20.0) withAttributes:titleAttributes];

    NSMutableParagraphStyle *messageParagraph = [[NSMutableParagraphStyle alloc] init];
    messageParagraph.alignment = NSTextAlignmentCenter;
    messageParagraph.lineBreakMode = NSLineBreakByWordWrapping;
    messageParagraph.lineSpacing = 3.0;
    NSDictionary<NSAttributedStringKey, id> *messageAttributes = @{
        NSFontAttributeName: [NSFont systemFontOfSize:12.0 weight:NSFontWeightRegular],
        NSForegroundColorAttributeName: WingWhite(1.0, 0.48),
        NSParagraphStyleAttributeName: messageParagraph
    };
    [self.messageText drawInRect:NSMakeRect(8.0, 118.0, MAX(10.0, width - 16.0), 42.0) withAttributes:messageAttributes];
}
@end

@interface WingSwitcherRowView : NSView
@property (nonatomic, copy) NSString *chatID;
@property (nonatomic, copy) NSString *titleText;
@property (nonatomic, copy) NSString *projectText;
@property (nonatomic, copy) NSString *providerText;
@property (nonatomic, assign) BOOL running;
@property (nonatomic, assign, getter=isActive) BOOL active;
@property (nonatomic, assign, getter=isKeyboardSelected) BOOL keyboardSelected;
@property (nonatomic, assign, getter=isHovered) BOOL hovered;
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, copy) void (^onSelect)(void);
- (void)configureWithChat:(WingChatItem *)chat active:(BOOL)active selected:(BOOL)selected accent:(NSColor *)accent;
@end

@interface WingSwitcherRowView ()
@property (nonatomic, strong) NSTrackingArea *hoverTrackingArea;
@end

@implementation WingSwitcherRowView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        [self setAccessibilityElement:YES];
        [self setAccessibilityRole:NSAccessibilityButtonRole];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)updateTrackingAreas {
    [super updateTrackingAreas];
    if (self.hoverTrackingArea) [self removeTrackingArea:self.hoverTrackingArea];
    self.hoverTrackingArea = [[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                          options:(NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect)
                                                            owner:self
                                                         userInfo:nil];
    [self addTrackingArea:self.hoverTrackingArea];
}
- (void)resetCursorRects {
    [super resetCursorRects];
    [self addCursorRect:self.bounds cursor:[NSCursor pointingHandCursor]];
}
- (void)setActive:(BOOL)active {
    if (_active == active) return;
    _active = active;
    [self setNeedsDisplay:YES];
}
- (void)setKeyboardSelected:(BOOL)keyboardSelected {
    if (_keyboardSelected == keyboardSelected) return;
    _keyboardSelected = keyboardSelected;
    [self setNeedsDisplay:YES];
}
- (void)setHovered:(BOOL)hovered {
    if (_hovered == hovered) return;
    _hovered = hovered;
    [self setNeedsDisplay:YES];
}
- (void)setAccentColor:(NSColor *)accentColor {
    NSColor *value = WingSwitcherAccent(accentColor);
    if (_accentColor == value || [_accentColor isEqual:value]) return;
    _accentColor = value;
    [self setNeedsDisplay:YES];
}
- (void)mouseEntered:(NSEvent *)event {
    [super mouseEntered:event];
    self.hovered = YES;
}
- (void)mouseExited:(NSEvent *)event {
    [super mouseExited:event];
    self.hovered = NO;
}
- (void)mouseDown:(NSEvent *)event {
    (void)event;
    if (self.onSelect) self.onSelect();
}
- (BOOL)accessibilityPerformPress {
    if (self.onSelect) {
        self.onSelect();
        return YES;
    }
    return NO;
}
- (void)configureWithChat:(WingChatItem *)chat active:(BOOL)active selected:(BOOL)selected accent:(NSColor *)accent {
    self.chatID = chat.id;
    self.titleText = chat.title.length > 0 ? chat.title : @"Untitled chat";
    self.projectText = chat.project ?: @"";
    self.providerText = chat.provider ?: @"";
    self.running = chat.running;
    _active = active;
    _keyboardSelected = selected;
    _accentColor = WingSwitcherAccent(accent);

    NSString *providerName = WingProviderName(chat.provider);
    NSMutableArray<NSString *> *accessibility = [NSMutableArray arrayWithObject:self.titleText];
    if (active) [accessibility addObject:@"Current"];
    if (chat.running) [accessibility addObject:@"Running"];
    [accessibility addObject:providerName];
    if (self.projectText.length > 0) [accessibility addObject:self.projectText];
    [self setAccessibilityLabel:[accessibility componentsJoinedByString:@", "]];
    [self setAccessibilityHelp:(active ? @"Current chat" : @"Switch to this chat")];

    NSMutableArray<NSString *> *tip = [NSMutableArray arrayWithObject:self.titleText];
    if (chat.running) [tip addObject:@"Running"];
    [tip addObject:providerName];
    if (self.projectText.length > 0) [tip addObject:self.projectText];
    self.toolTip = [tip componentsJoinedByString:@" · "];
    [self setNeedsDisplay:YES];
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width < 20.0 || height < 10.0) return;

    NSColor *accent = WingSwitcherAccent(self.accentColor);
    BOOL active = self.active;
    BOOL selected = self.keyboardSelected;
    BOOL hovered = self.hovered;
    NSRect roundedRect = NSInsetRect(self.bounds, 0.5, 0.5);
    NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:roundedRect xRadius:10.0 yRadius:10.0];

    if (active) {
        [[accent colorWithAlphaComponent:(selected ? 0.20 : 0.14)] setFill];
        [path fill];
    } else if (selected) {
        [WingWhite(1.0, 0.095) setFill];
        [path fill];
    } else if (hovered) {
        [WingWhite(1.0, 0.052) setFill];
        [path fill];
    }

    if (active || selected || hovered) {
        NSColor *border;
        CGFloat lineWidth = 1.0;
        if (active) {
            border = [accent colorWithAlphaComponent:(selected ? 0.54 : 0.34)];
            lineWidth = selected ? 1.15 : 1.0;
        } else if (selected) {
            border = [accent colorWithAlphaComponent:0.38];
            lineWidth = 1.1;
        } else {
            border = WingWhite(1.0, 0.065);
        }
        [border setStroke];
        path.lineWidth = lineWidth;
        [path stroke];
    }

    NSColor *tint = WingProviderTint(self.providerText, accent);
    NSRect tileRect = NSMakeRect(10.0, round((height - 24.0) * 0.5), 24.0, 24.0);
    NSBezierPath *tile = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(tileRect, 0.5, 0.5) xRadius:7.0 yRadius:7.0];
    [[tint colorWithAlphaComponent:(active ? 0.20 : 0.13)] setFill];
    [tile fill];
    [[tint colorWithAlphaComponent:(active ? 0.34 : 0.20)] setStroke];
    tile.lineWidth = 1.0;
    [tile stroke];
    WingDrawProviderGlyph(self.providerText, NSInsetRect(tileRect, 6.0, 6.0), WingBlend(tint, WingWhite(1.0, 1.0), 0.10));

    CGFloat rightEdge = width - 10.0;
    NSRect checkRect = NSZeroRect;
    if (active) {
        CGFloat checkSize = 17.0;
        checkRect = NSMakeRect(rightEdge - checkSize, round((height - checkSize) * 0.5), checkSize, checkSize);
        rightEdge = NSMinX(checkRect) - 8.0;
    }

    NSString *runningText = @"Running";
    NSFont *runningFont = [NSFont systemFontOfSize:10.5 weight:NSFontWeightSemibold];
    NSDictionary<NSAttributedStringKey, id> *runningAttributes = @{
        NSFontAttributeName: runningFont,
        NSForegroundColorAttributeName: WingBlend(accent, WingWhite(1.0, 1.0), 0.34)
    };
    NSSize runningSize = [runningText sizeWithAttributes:runningAttributes];
    NSRect runningRect = NSZeroRect;
    if (self.running) {
        CGFloat pillWidth = ceil(runningSize.width) + 8.0 * 2.0 + 6.0 + 5.0;
        CGFloat pillHeight = 20.0;
        runningRect = NSMakeRect(rightEdge - pillWidth, round((height - pillHeight) * 0.5), pillWidth, pillHeight);
        rightEdge = NSMinX(runningRect) - 8.0;
    }

    CGFloat titleX = 44.0;
    CGFloat titleWidth = MAX(0.0, rightEdge - titleX);
    if (titleWidth > 4.0) {
        NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
        paragraph.lineBreakMode = NSLineBreakByTruncatingTail;
        NSDictionary<NSAttributedStringKey, id> *titleAttributes = @{
            NSFontAttributeName: [NSFont systemFontOfSize:13.0 weight:(active ? NSFontWeightSemibold : NSFontWeightMedium)],
            NSForegroundColorAttributeName: (active ? WingWhite(0.99, 0.99)
                                                     : (selected ? WingWhite(0.97, 0.98) : WingWhite(0.89, 0.93))),
            NSParagraphStyleAttributeName: paragraph
        };
        [self.titleText drawInRect:NSMakeRect(titleX, round((height - 18.0) * 0.5) - 0.5, titleWidth, 18.0)
                    withAttributes:titleAttributes];
    }

    if (self.running) {
        NSBezierPath *pill = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(runningRect, 0.5, 0.5) xRadius:10.0 yRadius:10.0];
        [[accent colorWithAlphaComponent:(active ? 0.18 : 0.12)] setFill];
        [pill fill];
        [[accent colorWithAlphaComponent:(active ? 0.28 : 0.18)] setStroke];
        pill.lineWidth = 1.0;
        [pill stroke];

        CGFloat centerY = NSMidY(runningRect);
        NSRect dot = NSMakeRect(NSMinX(runningRect) + 8.0, round(centerY - 3.0), 6.0, 6.0);
        [WingBlend(accent, WingWhite(1.0, 1.0), 0.20) setFill];
        [[NSBezierPath bezierPathWithOvalInRect:dot] fill];
        [runningText drawAtPoint:NSMakePoint(round(NSMinX(runningRect) + 8.0 + 6.0 + 5.0),
                                             round(centerY - runningSize.height * 0.5))
                  withAttributes:runningAttributes];
    }

    if (active) {
        [accent setFill];
        [[NSBezierPath bezierPathWithOvalInRect:checkRect] fill];
        NSBezierPath *ring = [NSBezierPath bezierPathWithOvalInRect:NSInsetRect(checkRect, 0.5, 0.5)];
        ring.lineWidth = 1.0;
        [[WingBlend(accent, WingWhite(1.0, 1.0), 0.35) colorWithAlphaComponent:0.55] setStroke];
        [ring stroke];

        CGFloat cx = NSMidX(checkRect);
        CGFloat cy = NSMidY(checkRect);
        NSBezierPath *check = [NSBezierPath bezierPath];
        [check moveToPoint:NSMakePoint(cx - 3.6, cy - 0.2)];
        [check lineToPoint:NSMakePoint(cx - 1.1, cy + 2.4)];
        [check lineToPoint:NSMakePoint(cx + 3.8, cy - 2.7)];
        check.lineWidth = 1.9;
        check.lineCapStyle = NSLineCapStyleRound;
        check.lineJoinStyle = NSLineJoinStyleRound;
        [WingInkForAccent(accent) setStroke];
        [check stroke];
    }
}
@end

@interface WingSwitcherSearchField : NSSearchField
@property (nonatomic, copy) BOOL (^onKeyCommand)(NSEvent *event);
@end

@implementation WingSwitcherSearchField
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)keyDown:(NSEvent *)event {
    if (self.onKeyCommand && self.onKeyCommand(event)) return;
    [super keyDown:event];
}
@end

@interface WingSwitcherView : NSView
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, copy) void (^onSelectChat)(NSString *chatID);
@property (nonatomic, copy) void (^onBack)(void);
- (void)presentWithChats:(NSArray<WingChatItem *> *)chats active:(NSString *)activeID accent:(NSColor *)accent;
- (void)updateWithChats:(NSArray<WingChatItem *> *)chats active:(NSString *)activeID accent:(NSColor *)accent;
- (void)dismiss;
- (void)focusSearch;
- (void)layoutContents;
- (BOOL)handleKeyEvent:(NSEvent *)event;
@end

@interface WingSwitcherView () <NSSearchFieldDelegate, NSTextFieldDelegate>
@property (nonatomic, copy) NSArray<WingChatItem *> *allChats;
@property (nonatomic, copy) NSArray<WingChatItem *> *visibleChats;
@property (nonatomic, copy) NSArray<WingSwitcherGroup *> *groups;
@property (nonatomic, strong) NSMutableArray<WingSwitcherSectionHeaderView *> *headerViews;
@property (nonatomic, strong) NSMutableArray<WingSwitcherRowView *> *rows;
@property (nonatomic, strong) WingSwitcherEmptyView *emptyView;
@property (nonatomic, copy) NSString *activeChatID;
@property (nonatomic, copy) NSString *query;
@property (nonatomic, assign) NSInteger selectedIndex;
@property (nonatomic, assign) BOOL searchFocused;
@property (nonatomic, strong) WingIconButton *backButton;
@property (nonatomic, strong) WingSwitcherSearchField *searchField;
@property (nonatomic, strong) WingChatScrollView *scrollView;
@property (nonatomic, strong) WingSwitcherListView *listView;
@property (nonatomic, assign) NSRect searchBoxRect;
@property (nonatomic, assign) CGFloat toolbarHeight;
@property (nonatomic, assign) CGFloat footerHeight;
- (void)computeGroups;
- (void)rebuildRows;
- (void)layoutList;
- (NSInteger)indexOfChatID:(NSString *)chatID;
- (void)applyQueryFromSearchField;
- (void)configureSearchEditor;
- (void)scrollToTop;
- (void)scrollSelectionToVisible;
- (void)selectRowAtIndex:(NSInteger)index;
- (void)selectIndex:(NSInteger)index scroll:(BOOL)scroll;
- (void)updateSelectionAppearance;
- (void)moveSelectionBy:(NSInteger)delta;
- (void)activateSelectedChat;
@end

@implementation WingSwitcherView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _allChats = @[];
        _visibleChats = @[];
        _groups = @[];
        _headerViews = [NSMutableArray array];
        _rows = [NSMutableArray array];
        _activeChatID = @"";
        _query = @"";
        _selectedIndex = -1;
        _searchFocused = NO;
        _searchBoxRect = NSZeroRect;
        _toolbarHeight = 54.0;
        _footerHeight = 34.0;

        [self setAccessibilityElement:YES];
        [self setAccessibilityRole:NSAccessibilityGroupRole];
        [self setAccessibilityLabel:@"Chat switcher"];

        _backButton = [[WingIconButton alloc] initWithFrame:NSZeroRect];
        [_backButton setSymbolNamed:@"chevron.left" fallback:@"‹"];
        [_backButton setTintColor:WingWhite(0.84, 0.88)];
        _backButton.toolTip = @"Back to chat";
        [_backButton setAccessibilityLabel:@"Back to chat"];
        [_backButton setAccessibilityHelp:@"Return to the current chat"];
        _backButton.target = self;
        _backButton.action = @selector(backPressed:);
        [self addSubview:_backButton];

        _searchField = [[WingSwitcherSearchField alloc] initWithFrame:NSZeroRect];
        _searchField.bordered = NO;
        _searchField.drawsBackground = NO;
        _searchField.backgroundColor = [NSColor clearColor];
        _searchField.focusRingType = NSFocusRingTypeNone;
        NSTextFieldCell *searchCell = (NSTextFieldCell *)_searchField.cell;
        searchCell.bordered = NO;
        searchCell.drawsBackground = NO;
        searchCell.scrollable = YES;
        searchCell.usesSingleLineMode = YES;
        searchCell.lineBreakMode = NSLineBreakByTruncatingTail;
        NSFont *searchFont = [NSFont systemFontOfSize:13.0 weight:NSFontWeightRegular];
        _searchField.font = searchFont;
        _searchField.textColor = WingWhite(0.95, 0.96);
        _searchField.controlSize = NSControlSizeRegular;
        _searchField.sendsSearchStringImmediately = YES;
        _searchField.sendsWholeSearchString = NO;
        _searchField.delegate = self;
        _searchField.target = self;
        _searchField.action = @selector(searchFieldAction:);
        _searchField.placeholderAttributedString = [[NSAttributedString alloc] initWithString:@"Search chats by title, project, or provider…"
                                                                                  attributes:@{
            NSFontAttributeName: searchFont,
            NSForegroundColorAttributeName: WingWhite(1.0, 0.35)
        }];
        [_searchField setAccessibilityLabel:@"Search chats"];
        [_searchField setAccessibilityHelp:@"Filter chats by title, project, or provider"];
        __weak typeof(self) weakSelf = self;
        _searchField.onKeyCommand = ^BOOL(NSEvent *event) {
            WingSwitcherView *strongSelf = weakSelf;
            return strongSelf ? [strongSelf handleKeyEvent:event] : NO;
        };
        [self addSubview:_searchField];

        _scrollView = [[WingChatScrollView alloc] initWithFrame:NSZeroRect];
        _scrollView.drawsBackground = NO;
        _scrollView.borderType = NSNoBorder;
        _scrollView.hasVerticalScroller = YES;
        _scrollView.hasHorizontalScroller = NO;
        _scrollView.scrollerStyle = NSScrollerStyleOverlay;
        _scrollView.autohidesScrollers = NO;
        _scrollView.scrollerKnobStyle = NSScrollerKnobStyleLight;
        WingOverlayScroller *scroller = [[WingOverlayScroller alloc] initWithFrame:NSMakeRect(0.0, 0.0, 8.0, 10.0)];
        scroller.controlSize = NSControlSizeSmall;
        _scrollView.verticalScroller = scroller;
        _scrollView.verticalScrollElasticity = NSScrollElasticityAutomatic;
        _scrollView.horizontalScrollElasticity = NSScrollElasticityNone;
        _scrollView.contentView.drawsBackground = NO;
        _scrollView.contentView.postsBoundsChangedNotifications = NO;
        _listView = [[WingSwitcherListView alloc] initWithFrame:NSZeroRect];
        _scrollView.documentView = _listView;
        [self addSubview:_scrollView];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (void)setAccentColor:(NSColor *)accentColor {
    NSColor *value = WingSwitcherAccent(accentColor);
    if (_accentColor == value || [_accentColor isEqual:value]) return;
    _accentColor = value;
    for (WingSwitcherRowView *row in self.rows) {
        row.accentColor = value;
    }
    NSTextView *editor = (NSTextView *)self.searchField.currentEditor;
    if ([editor isKindOfClass:[NSTextView class]]) {
        editor.insertionPointColor = value;
    }
    [self setNeedsDisplay:YES];
}
- (void)setSearchFocused:(BOOL)searchFocused {
    if (_searchFocused == searchFocused) return;
    _searchFocused = searchFocused;
    [self setNeedsDisplay:YES];
}
- (void)backPressed:(id)sender {
    (void)sender;
    if (self.onBack) self.onBack();
}
- (void)searchFieldAction:(id)sender {
    if (sender != self.searchField) return;
    [self applyQueryFromSearchField];
}
- (void)presentWithChats:(NSArray<WingChatItem *> *)chats active:(NSString *)activeID accent:(NSColor *)accent {
    self.allChats = chats ?: @[];
    self.activeChatID = activeID ?: @"";
    self.accentColor = WingSwitcherAccent(accent);
    self.query = @"";
    self.searchField.stringValue = @"";
    self.searchFocused = NO;
    [self computeGroups];
    NSInteger activeIndex = [self indexOfChatID:self.activeChatID];
    self.selectedIndex = activeIndex >= 0 ? activeIndex : (self.visibleChats.count > 0 ? 0 : -1);
    [self rebuildRows];
    [self layoutContents];
    [self scrollSelectionToVisible];
    [self setNeedsDisplay:YES];
}
- (void)updateWithChats:(NSArray<WingChatItem *> *)chats active:(NSString *)activeID accent:(NSColor *)accent {
    NSString *selectedID = nil;
    if (self.selectedIndex >= 0 && self.selectedIndex < (NSInteger)self.visibleChats.count) {
        selectedID = self.visibleChats[(NSUInteger)self.selectedIndex].id;
    }
    NSInteger oldIndex = self.selectedIndex;
    self.allChats = chats ?: @[];
    self.activeChatID = activeID ?: @"";
    if (accent) self.accentColor = accent;
    [self computeGroups];
    NSInteger newIndex = selectedID ? [self indexOfChatID:selectedID] : -1;
    if (newIndex < 0) {
        if (self.visibleChats.count == 0) {
            newIndex = -1;
        } else {
            newIndex = MIN(MAX(oldIndex, 0), (NSInteger)self.visibleChats.count - 1);
        }
    }
    self.selectedIndex = newIndex;
    [self rebuildRows];
    [self layoutContents];
    [self scrollSelectionToVisible];
    [self setNeedsDisplay:YES];
}
- (void)dismiss {
    self.query = @"";
    self.searchField.stringValue = @"";
    self.searchFocused = NO;
    if (self.window) [self.window makeFirstResponder:nil];
    [self setNeedsDisplay:YES];
}
- (void)focusSearch {
    if (!self.window) return;
    [self.window makeFirstResponder:self.searchField];
    [self configureSearchEditor];
    NSText *editor = self.searchField.currentEditor;
    if (editor) {
        [editor setSelectedRange:NSMakeRange(editor.string.length, 0)];
    }
}
- (void)configureSearchEditor {
    NSTextView *editor = (NSTextView *)self.searchField.currentEditor;
    if (![editor isKindOfClass:[NSTextView class]]) return;
    editor.textContainerInset = NSMakeSize(26.0, 7.0);
    editor.textContainer.lineFragmentPadding = 0.0;
    editor.insertionPointColor = WingSwitcherAccent(self.accentColor);
}
- (void)computeGroups {
    NSArray<WingChatItem *> *filtered = WingFilterChats(self.allChats, self.query);
    NSMutableArray<WingChatItem *> *unfiled = [NSMutableArray array];
    NSMutableArray<WingSwitcherGroup *> *projectGroups = [NSMutableArray array];
    NSMutableDictionary<NSString *, WingSwitcherGroup *> *byProject = [NSMutableDictionary dictionary];
    NSMutableArray<WingSwitcherGroup *> *groups = [NSMutableArray array];
    NSMutableArray<WingChatItem *> *flat = [NSMutableArray array];

    for (WingChatItem *chat in filtered) {
        NSString *project = [chat.project stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] ?: @"";
        if (project.length == 0) {
            [unfiled addObject:chat];
            continue;
        }
        WingSwitcherGroup *group = byProject[project];
        if (!group) {
            group = [[WingSwitcherGroup alloc] init];
            group.label = project;
            group.chats = [NSMutableArray array];
            byProject[project] = group;
            [projectGroups addObject:group];
        }
        [group.chats addObject:chat];
    }

    if (unfiled.count > 0) {
        WingSwitcherGroup *recent = [[WingSwitcherGroup alloc] init];
        recent.label = @"Recent";
        recent.chats = unfiled;
        [groups addObject:recent];
        [flat addObjectsFromArray:unfiled];
    }
    for (WingSwitcherGroup *group in projectGroups) {
        [groups addObject:group];
        [flat addObjectsFromArray:group.chats];
    }
    self.groups = [groups copy];
    self.visibleChats = [flat copy];
}
- (NSInteger)indexOfChatID:(NSString *)chatID {
    if (chatID.length == 0) return -1;
    for (NSUInteger index = 0; index < self.visibleChats.count; index++) {
        if ([self.visibleChats[index].id isEqualToString:chatID]) return (NSInteger)index;
    }
    return -1;
}
- (void)rebuildRows {
    for (NSView *view in self.listView.subviews) {
        [view removeFromSuperview];
    }
    [self.headerViews removeAllObjects];
    [self.rows removeAllObjects];
    self.emptyView = nil;

    if (self.visibleChats.count == 0) {
        WingSwitcherEmptyView *empty = [[WingSwitcherEmptyView alloc] initWithFrame:NSZeroRect];
        if (self.allChats.count > 0) {
            empty.titleText = @"No chats found";
            empty.messageText = @"Try a different title, project, or provider.";
        } else {
            empty.titleText = @"No chats yet";
            empty.messageText = @"Start a new chat and it will appear here.";
        }
        [self.listView addSubview:empty];
        self.emptyView = empty;
        return;
    }

    __weak typeof(self) weakSelf = self;
    NSString *activeID = self.activeChatID ?: @"";
    NSUInteger rowIndex = 0;
    for (WingSwitcherGroup *group in self.groups) {
        WingSwitcherSectionHeaderView *header = [[WingSwitcherSectionHeaderView alloc] initWithFrame:NSZeroRect];
        header.labelText = group.label;
        [self.listView addSubview:header];
        [self.headerViews addObject:header];
        for (WingChatItem *chat in group.chats) {
            WingSwitcherRowView *row = [[WingSwitcherRowView alloc] initWithFrame:NSZeroRect];
            BOOL active = [chat.id isEqualToString:activeID];
            BOOL selected = ((NSInteger)rowIndex == self.selectedIndex);
            [row configureWithChat:chat active:active selected:selected accent:self.accentColor];
            NSInteger indexForRow = (NSInteger)rowIndex;
            row.onSelect = ^{
                WingSwitcherView *strongSelf = weakSelf;
                if (strongSelf) [strongSelf selectRowAtIndex:indexForRow];
            };
            [self.listView addSubview:row];
            [self.rows addObject:row];
            rowIndex++;
        }
    }
}
- (void)layoutContents {
    NSRect bounds = self.bounds;
    CGFloat width = bounds.size.width;
    CGFloat height = bounds.size.height;
    if (width <= 4.0 || height <= 4.0) return;

    CGFloat toolbarHeight = 54.0;
    CGFloat footerHeight = 34.0;
    self.toolbarHeight = toolbarHeight;
    self.footerHeight = footerHeight;
    CGFloat backSize = 28.0;
    self.backButton.frame = NSMakeRect(12.0, round((toolbarHeight - backSize) * 0.5), backSize, backSize);
    CGFloat boxX = 48.0;
    self.searchBoxRect = NSMakeRect(boxX, 10.0, MAX(80.0, width - boxX - 12.0), 34.0);
    self.searchField.frame = NSInsetRect(self.searchBoxRect, 2.0, 2.0);
    self.scrollView.frame = NSMakeRect(0.0, toolbarHeight, width, MAX(0.0, height - toolbarHeight - footerHeight));
    [self layoutList];
    [self setNeedsDisplay:YES];
}
- (void)layoutList {
    CGFloat scrollWidth = self.scrollView.contentSize.width;
    if (scrollWidth <= 4.0) scrollWidth = self.bounds.size.width;
    CGFloat scrollHeight = self.scrollView.contentSize.height;
    if (self.emptyView) {
        self.listView.frame = NSMakeRect(0.0, 0.0, scrollWidth, MAX(scrollHeight, 240.0));
        self.emptyView.frame = NSMakeRect(20.0, 24.0, MAX(40.0, scrollWidth - 40.0), 200.0);
        return;
    }

    CGFloat y = 4.0;
    NSUInteger rowIndex = 0;
    CGFloat rowWidth = MAX(40.0, scrollWidth - 20.0);
    for (NSUInteger groupIndex = 0; groupIndex < self.groups.count; groupIndex++) {
        WingSwitcherGroup *group = self.groups[groupIndex];
        if (groupIndex < self.headerViews.count) {
            WingSwitcherSectionHeaderView *header = self.headerViews[groupIndex];
            header.frame = NSMakeRect(16.0, y, MAX(20.0, scrollWidth - 32.0), 24.0);
        }
        y += 24.0;
        for (NSUInteger chatIndex = 0; chatIndex < group.chats.count; chatIndex++) {
            if (rowIndex < self.rows.count) {
                WingSwitcherRowView *row = self.rows[rowIndex];
                row.frame = NSMakeRect(10.0, y, rowWidth, 40.0);
            }
            rowIndex++;
            y += 40.0 + 2.0;
        }
        y += 6.0;
    }
    self.listView.frame = NSMakeRect(0.0, 0.0, scrollWidth, MAX(y + 2.0, scrollHeight));
}
- (void)applyQueryFromSearchField {
    NSString *value = self.searchField.stringValue ?: @"";
    if ([value isEqualToString:(self.query ?: @"")]) return;
    self.query = [value copy];
    [self computeGroups];
    self.selectedIndex = self.visibleChats.count > 0 ? 0 : -1;
    [self rebuildRows];
    [self layoutContents];
    [self scrollToTop];
    [self setNeedsDisplay:YES];
}
- (void)scrollToTop {
    NSClipView *clip = self.scrollView.contentView;
    if (!clip) return;
    [clip setBoundsOrigin:NSZeroPoint];
    [self.scrollView reflectScrolledClipView:clip];
}
- (void)scrollSelectionToVisible {
    if (self.selectedIndex < 0 || self.selectedIndex >= (NSInteger)self.rows.count) return;
    WingSwitcherRowView *row = self.rows[(NSUInteger)self.selectedIndex];
    if (!row) return;
    [self.listView scrollRectToVisible:NSInsetRect(row.frame, 0.0, -4.0)];
    [self.scrollView reflectScrolledClipView:self.scrollView.contentView];
}
- (void)selectRowAtIndex:(NSInteger)index {
    if (index < 0 || index >= (NSInteger)self.visibleChats.count) return;
    self.selectedIndex = index;
    [self updateSelectionAppearance];
    NSString *chatID = self.visibleChats[(NSUInteger)index].id;
    if (self.onSelectChat) self.onSelectChat(chatID);
}
- (void)selectIndex:(NSInteger)index scroll:(BOOL)scroll {
    if (index < 0 || index >= (NSInteger)self.visibleChats.count) return;
    self.selectedIndex = index;
    [self updateSelectionAppearance];
    if (scroll) [self scrollSelectionToVisible];
}
- (void)updateSelectionAppearance {
    for (NSUInteger index = 0; index < self.rows.count; index++) {
        self.rows[index].keyboardSelected = ((NSInteger)index == self.selectedIndex);
    }
}
- (void)moveSelectionBy:(NSInteger)delta {
    NSInteger count = (NSInteger)self.visibleChats.count;
    if (count <= 0) return;
    NSInteger current = self.selectedIndex;
    if (current < 0 || current >= count) current = (delta > 0 ? -1 : 0);
    NSInteger next = (current + delta) % count;
    if (next < 0) next += count;
    self.selectedIndex = next;
    [self updateSelectionAppearance];
    [self scrollSelectionToVisible];
}
- (void)activateSelectedChat {
    if (self.selectedIndex < 0 || self.selectedIndex >= (NSInteger)self.visibleChats.count) return;
    NSString *chatID = self.visibleChats[(NSUInteger)self.selectedIndex].id;
    if (self.onSelectChat) self.onSelectChat(chatID);
}
- (BOOL)handleKeyEvent:(NSEvent *)event {
    if (!event) return NO;
    NSEventModifierFlags flags = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
    if (flags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption)) return NO;
    switch (event.keyCode) {
        case 53: // Escape
            if (self.onBack) self.onBack();
            return YES;
        case 126: // Up
            [self moveSelectionBy:-1];
            return YES;
        case 125: // Down
            [self moveSelectionBy:1];
            return YES;
        case 36: // Return
        case 76: // Keypad Enter
            [self activateSelectedChat];
            return YES;
        case 115: // Home
            [self selectIndex:0 scroll:YES];
            return YES;
        case 119: // End
            [self selectIndex:(NSInteger)self.visibleChats.count - 1 scroll:YES];
            return YES;
        default:
            return NO;
    }
}
- (void)controlTextDidChange:(NSNotification *)notification {
    if (notification.object != self.searchField) return;
    [self applyQueryFromSearchField];
}
- (void)controlTextDidBeginEditing:(NSNotification *)notification {
    if (notification.object != self.searchField) return;
    self.searchFocused = YES;
    [self configureSearchEditor];
}
- (void)controlTextDidEndEditing:(NSNotification *)notification {
    if (notification.object != self.searchField) return;
    self.searchFocused = NO;
}
- (BOOL)control:(NSControl *)control textView:(NSTextView *)textView doCommandBySelector:(SEL)commandSelector {
    (void)textView;
    if (control != self.searchField) return NO;
    if (commandSelector == @selector(moveUp:)) {
        [self moveSelectionBy:-1];
        return YES;
    }
    if (commandSelector == @selector(moveDown:)) {
        [self moveSelectionBy:1];
        return YES;
    }
    if (commandSelector == @selector(insertNewline:) || commandSelector == @selector(insertNewlineIgnoringFieldEditor:)) {
        [self activateSelectedChat];
        return YES;
    }
    if (commandSelector == @selector(cancelOperation:)) {
        if (self.onBack) self.onBack();
        return YES;
    }
    if (commandSelector == @selector(scrollToBeginningOfDocument:)) {
        [self selectIndex:0 scroll:YES];
        return YES;
    }
    if (commandSelector == @selector(scrollToEndOfDocument:)) {
        [self selectIndex:(NSInteger)self.visibleChats.count - 1 scroll:YES];
        return YES;
    }
    return NO;
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect bounds = self.bounds;
    CGFloat width = bounds.size.width;
    CGFloat height = bounds.size.height;
    if (width <= 4.0 || height <= 4.0) return;

    CGFloat radius = 19.0;
    NSRect fillRect = NSMakeRect(1.0, 0.0, width - 2.0, height - 1.0);
    NSBezierPath *shape = [NSBezierPath bezierPath];
    [shape moveToPoint:NSMakePoint(NSMinX(fillRect), NSMinY(fillRect))];
    [shape lineToPoint:NSMakePoint(NSMaxX(fillRect), NSMinY(fillRect))];
    [shape lineToPoint:NSMakePoint(NSMaxX(fillRect), NSMaxY(fillRect) - radius)];
    [shape curveToPoint:NSMakePoint(NSMaxX(fillRect) - radius, NSMaxY(fillRect))
          controlPoint1:NSMakePoint(NSMaxX(fillRect), NSMaxY(fillRect) - radius * 0.45)
          controlPoint2:NSMakePoint(NSMaxX(fillRect) - radius * 0.45, NSMaxY(fillRect))];
    [shape lineToPoint:NSMakePoint(NSMinX(fillRect) + radius, NSMaxY(fillRect))];
    [shape curveToPoint:NSMakePoint(NSMinX(fillRect), NSMaxY(fillRect) - radius)
          controlPoint1:NSMakePoint(NSMinX(fillRect) + radius * 0.45, NSMaxY(fillRect))
          controlPoint2:NSMakePoint(NSMinX(fillRect), NSMaxY(fillRect) - radius * 0.45)];
    [shape closePath];

    [NSGraphicsContext saveGraphicsState];
    [shape addClip];
    // The switcher's custom controls use a fixed light-on-dark appearance.
    [WingWhite(0.071, 1.0) setFill];
    [shape fill];
    [NSGraphicsContext restoreGraphicsState];

    NSColor *accent = WingSwitcherAccent(self.accentColor);
    CGFloat scale = self.window.backingScaleFactor > 0.0 ? self.window.backingScaleFactor : 2.0;
    CGFloat hairline = 1.0 / scale;
    [WingWhite(1.0, 0.065) setFill];
    NSRectFillUsingOperation(NSMakeRect(1.0, floor(self.toolbarHeight * scale) / scale, width - 2.0, hairline),
                             NSCompositingOperationSourceOver);
    NSRectFillUsingOperation(NSMakeRect(1.0, floor((height - self.footerHeight) * scale) / scale, width - 2.0, hairline),
                             NSCompositingOperationSourceOver);

    if (!NSIsEmptyRect(self.searchBoxRect)) {
        NSBezierPath *box = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.searchBoxRect, 0.5, 0.5)
                                                            xRadius:10.0
                                                            yRadius:10.0];
        NSColor *fill = self.searchFocused ? WingWhite(1.0, 0.072) : WingWhite(1.0, 0.05);
        [fill setFill];
        [box fill];
        NSColor *border = self.searchFocused
            ? [accent colorWithAlphaComponent:0.48]
            : WingWhite(1.0, 0.095);
        [border setStroke];
        box.lineWidth = self.searchFocused ? 1.15 : 1.0;
        [box stroke];
    }

    CGFloat footerCenterY = height - self.footerHeight * 0.5;
    CGFloat hintX = 16.0;
    hintX = WingDrawKeyHint(@"↑↓", @"Navigate", hintX, footerCenterY) + 14.0;
    hintX = WingDrawKeyHint(@"↵", @"Open", hintX, footerCenterY) + 14.0;
    WingDrawKeyHint(@"esc", @"Back", hintX, footerCenterY);
}
@end

#pragma mark - Composer

static const CGFloat kWingComposerMinHeight = 48.0;
static const CGFloat kWingComposerMaxHeight = 124.0;
static const CGFloat kWingComposerPreviewHeight = 56.0;
static const CGFloat kWingComposerThumbnailSize = 44.0;
static const CGFloat kWingComposerMaxTotalHeight = kWingComposerMaxHeight + kWingComposerPreviewHeight;
static const CGFloat kWingComposerPadX = 16.0;
static const CGFloat kWingComposerPadY = 8.0;
static const CGFloat kWingComposerRightReserve = 50.0;

static const NSUInteger kWingMaxDraftImages = 4;
static const NSUInteger kWingMaxImageBytes = 5 * 1024 * 1024;
static const NSUInteger kWingMaxTotalImageBytes = 32 * 1024 * 1024;
static const NSInteger kWingMaxImageDimension = 4096;
static const long long kWingMaxImagePixels = 16000000LL;

static NSString *WingImageProviderError(NSString *provider) {
    NSString *key = [provider isKindOfClass:[NSString class]] ? provider.lowercaseString : @"";
    if ([key isEqualToString:@"antigravity"]) {
        return @"Antigravity is text-only. Remove images or choose another provider.";
    }
    if ([key isEqualToString:@"claude"]) {
        return @"Claude image delivery is not locally verified. Choose Codex or OpenCode.";
    }
    return @"";
}

static BOOL WingImageDimensionsAllowed(NSInteger width, NSInteger height) {
    if (width <= 0 || height <= 0) return NO;
    if (width > kWingMaxImageDimension || height > kWingMaxImageDimension) return NO;
    return (long long)width * (long long)height <= kWingMaxImagePixels;
}

static BOOL WingPNGDimensions(NSData *data, NSInteger *outWidth, NSInteger *outHeight) {
    if (![data isKindOfClass:[NSData class]] || data.length < 24) return NO;
    const unsigned char *bytes = (const unsigned char *)data.bytes;
    static const unsigned char signature[8] = {0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'};
    if (memcmp(bytes, signature, 8) != 0) return NO;
    if (memcmp(bytes + 12, "IHDR", 4) != 0) return NO;
    uint32_t width = ((uint32_t)bytes[16] << 24) | ((uint32_t)bytes[17] << 16) |
                     ((uint32_t)bytes[18] << 8) | (uint32_t)bytes[19];
    uint32_t height = ((uint32_t)bytes[20] << 24) | ((uint32_t)bytes[21] << 16) |
                      ((uint32_t)bytes[22] << 8) | (uint32_t)bytes[23];
    if (width == 0 || height == 0) return NO;
    if (outWidth) *outWidth = (NSInteger)width;
    if (outHeight) *outHeight = (NSInteger)height;
    return YES;
}

static BOOL WingJPEGDimensions(NSData *data, NSInteger *outWidth, NSInteger *outHeight) {
    if (![data isKindOfClass:[NSData class]] || data.length < 4) return NO;
    const unsigned char *bytes = (const unsigned char *)data.bytes;
    NSUInteger length = data.length;
    if (bytes[0] != 0xFF || bytes[1] != 0xD8) return NO;
    NSUInteger pos = 2;
    while (pos + 4 <= length) {
        if (bytes[pos] != 0xFF) break;
        while (pos < length && bytes[pos] == 0xFF) pos++;
        if (pos >= length) break;
        unsigned char marker = bytes[pos++];
        if (marker == 0xD9 || marker == 0xDA) break;
        if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
        if (pos + 2 > length) break;
        NSUInteger segmentLength = ((NSUInteger)bytes[pos] << 8) | (NSUInteger)bytes[pos + 1];
        if (segmentLength < 2 || pos + segmentLength > length) break;
        BOOL sof = (marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7) ||
                   (marker >= 0xC9 && marker <= 0xCB) || (marker >= 0xCD && marker <= 0xCF);
        if (sof && segmentLength >= 7) {
            NSInteger height = ((NSInteger)bytes[pos + 3] << 8) | (NSInteger)bytes[pos + 4];
            NSInteger width = ((NSInteger)bytes[pos + 5] << 8) | (NSInteger)bytes[pos + 6];
            if (width <= 0 || height <= 0) return NO;
            if (outWidth) *outWidth = width;
            if (outHeight) *outHeight = height;
            return YES;
        }
        pos += segmentLength;
    }
    return NO;
}

static NSBitmapImageRep *WingBitmapRepFromImage(NSImage *image) {
    if (!image) return nil;
    NSBitmapImageRep *best = nil;
    for (NSImageRep *rep in image.representations) {
        if (![rep isKindOfClass:[NSBitmapImageRep class]]) continue;
        NSBitmapImageRep *bitmap = (NSBitmapImageRep *)rep;
        if (bitmap.pixelsWide <= 0 || bitmap.pixelsHigh <= 0) continue;
        long long area = (long long)bitmap.pixelsWide * (long long)bitmap.pixelsHigh;
        long long bestArea = best ? (long long)best.pixelsWide * (long long)best.pixelsHigh : 0;
        if (!best || area > bestArea) best = bitmap;
    }
    if (best) return best;
    CGImageRef cgImage = [image CGImageForProposedRect:NULL context:nil hints:nil];
    if (!cgImage) return nil;
    CGImageRef retained = CGImageRetain(cgImage);
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:retained];
    CGImageRelease(retained);
    return rep;
}

static NSBitmapImageRep *WingRenderBitmapRep(NSBitmapImageRep *source, NSInteger targetWidth, NSInteger targetHeight, BOOL opaque) {
    if (!source || targetWidth <= 0 || targetHeight <= 0) return nil;
    CGImageRef cgImage = source.CGImage;
    if (!cgImage) return nil;
    CGColorSpaceRef colorSpace = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    if (!colorSpace) return nil;
    CGBitmapInfo bitmapInfo = opaque ? (CGBitmapInfo)kCGImageAlphaNoneSkipLast : (CGBitmapInfo)kCGImageAlphaPremultipliedLast;
    CGContextRef context = CGBitmapContextCreate(NULL, (size_t)targetWidth, (size_t)targetHeight, 8, 0, colorSpace, bitmapInfo);
    CGColorSpaceRelease(colorSpace);
    if (!context) return nil;
    CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
    if (opaque) {
        CGContextSetRGBFillColor(context, 1.0, 1.0, 1.0, 1.0);
        CGContextFillRect(context, CGRectMake(0.0, 0.0, (CGFloat)targetWidth, (CGFloat)targetHeight));
    }
    CGContextDrawImage(context, CGRectMake(0.0, 0.0, (CGFloat)targetWidth, (CGFloat)targetHeight), cgImage);
    CGImageRef output = CGBitmapContextCreateImage(context);
    CGContextRelease(context);
    if (!output) return nil;
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:output];
    CGImageRelease(output);
    return rep;
}

static NSBitmapImageRep *WingScaleBitmapRepToLimits(NSBitmapImageRep *source, BOOL opaque) {
    if (!source || source.pixelsWide <= 0 || source.pixelsHigh <= 0) return nil;
    NSInteger width = source.pixelsWide;
    NSInteger height = source.pixelsHigh;
    double scale = 1.0;
    if (width > kWingMaxImageDimension) scale = MIN(scale, (double)kWingMaxImageDimension / (double)width);
    if (height > kWingMaxImageDimension) scale = MIN(scale, (double)kWingMaxImageDimension / (double)height);
    double pixels = (double)width * (double)height;
    if (pixels > (double)kWingMaxImagePixels) scale = MIN(scale, sqrt((double)kWingMaxImagePixels / pixels));
    NSInteger targetWidth = (NSInteger)floor((double)width * scale);
    NSInteger targetHeight = (NSInteger)floor((double)height * scale);
    if (targetWidth < 1) targetWidth = 1;
    if (targetHeight < 1) targetHeight = 1;
    if (targetWidth == width && targetHeight == height && !opaque) return source;
    return WingRenderBitmapRep(source, targetWidth, targetHeight, opaque);
}

static NSData *WingEncodeBitmapRep(NSBitmapImageRep *rep, NSString *mime, CGFloat quality) {
    if (!rep) return nil;
    if ([mime isEqualToString:@"image/jpeg"]) {
        return [rep representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @(quality)}];
    }
    return [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
}

static WingDraftImage *WingDraftImageFromBitmapRep(NSBitmapImageRep *source, NSString *namePrefix, NSString **outError) {
    if (!source || source.pixelsWide <= 0 || source.pixelsHigh <= 0) {
        if (outError) *outError = @"That image couldn't be read.";
        return nil;
    }
    NSBitmapImageRep *pngRep = WingScaleBitmapRepToLimits(source, NO);
    NSData *pngData = WingEncodeBitmapRep(pngRep, @"image/png", 1.0);
    if (pngData.length > 0 && pngData.length <= kWingMaxImageBytes) {
        return [WingDraftImage imageWithName:[namePrefix stringByAppendingString:@".png"] mime:@"image/png" data:pngData];
    }

    NSArray<NSNumber *> *qualities = @[@0.9, @0.8, @0.7, @0.6, @0.5];
    NSInteger width = source.pixelsWide;
    NSInteger height = source.pixelsHigh;
    double scale = 1.0;
    if (width > kWingMaxImageDimension) scale = MIN(scale, (double)kWingMaxImageDimension / (double)width);
    if (height > kWingMaxImageDimension) scale = MIN(scale, (double)kWingMaxImageDimension / (double)height);
    double pixels = (double)width * (double)height;
    if (pixels > (double)kWingMaxImagePixels) scale = MIN(scale, sqrt((double)kWingMaxImagePixels / pixels));
    NSInteger targetWidth = MAX((NSInteger)1, (NSInteger)floor((double)width * scale));
    NSInteger targetHeight = MAX((NSInteger)1, (NSInteger)floor((double)height * scale));
    for (int attempt = 0; attempt < 5; attempt++) {
        NSBitmapImageRep *jpegRep = WingRenderBitmapRep(source, targetWidth, targetHeight, YES);
        for (NSNumber *quality in qualities) {
            NSData *jpegData = WingEncodeBitmapRep(jpegRep, @"image/jpeg", quality.doubleValue);
            if (jpegData.length > 0 && jpegData.length <= kWingMaxImageBytes) {
                return [WingDraftImage imageWithName:[namePrefix stringByAppendingString:@".jpg"] mime:@"image/jpeg" data:jpegData];
            }
        }
        if (targetWidth <= 64 && targetHeight <= 64) break;
        targetWidth = MAX((NSInteger)1, (NSInteger)floor((double)targetWidth * 0.75));
        targetHeight = MAX((NSInteger)1, (NSInteger)floor((double)targetHeight * 0.75));
    }
    if (outError) *outError = @"Use PNG or JPEG images up to 5 MiB each.";
    return nil;
}

static BOOL WingPasteboardHasImage(NSPasteboard *pasteboard) {
    if (!pasteboard) return NO;
    NSArray<NSPasteboardType> *types = @[NSPasteboardTypePNG, NSPasteboardTypeTIFF, @"public.jpeg"];
    if ([pasteboard availableTypeFromArray:types] != nil) return YES;
    return [pasteboard canReadObjectForClasses:@[[NSImage class]] options:nil];
}

static WingDraftImage *WingReadClipboardImage(NSPasteboard *pasteboard, NSString *namePrefix, NSString **outError) {
    if (outError) *outError = nil;
    if (!pasteboard) {
        if (outError) *outError = @"The clipboard is empty.";
        return nil;
    }
    NSData *pngData = [pasteboard dataForType:NSPasteboardTypePNG];
    if (pngData.length > 0) {
        NSInteger width = 0, height = 0;
        if (WingPNGDimensions(pngData, &width, &height)) {
            if (WingImageDimensionsAllowed(width, height) && pngData.length <= kWingMaxImageBytes) {
                return [WingDraftImage imageWithName:[namePrefix stringByAppendingString:@".png"] mime:@"image/png" data:pngData];
            }
            NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithData:pngData];
            if (rep && rep.pixelsWide > 0 && rep.pixelsHigh > 0) {
                NSString *error = nil;
                WingDraftImage *image = WingDraftImageFromBitmapRep(rep, namePrefix, &error);
                if (image) return image;
                if (outError) *outError = error;
                return nil;
            }
        }
    }
    NSData *jpegData = [pasteboard dataForType:@"public.jpeg"];
    if (jpegData.length > 0) {
        NSInteger width = 0, height = 0;
        if (WingJPEGDimensions(jpegData, &width, &height)) {
            if (WingImageDimensionsAllowed(width, height) && jpegData.length <= kWingMaxImageBytes) {
                return [WingDraftImage imageWithName:[namePrefix stringByAppendingString:@".jpg"] mime:@"image/jpeg" data:jpegData];
            }
            NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithData:jpegData];
            if (rep && rep.pixelsWide > 0 && rep.pixelsHigh > 0) {
                NSString *error = nil;
                WingDraftImage *image = WingDraftImageFromBitmapRep(rep, namePrefix, &error);
                if (image) return image;
                if (outError) *outError = error;
                return nil;
            }
        }
    }
    NSData *tiffData = [pasteboard dataForType:NSPasteboardTypeTIFF];
    if (tiffData.length > 0) {
        NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithData:tiffData];
        if (rep && rep.pixelsWide > 0 && rep.pixelsHigh > 0) {
            NSString *error = nil;
            WingDraftImage *image = WingDraftImageFromBitmapRep(rep, namePrefix, &error);
            if (image) return image;
            if (outError) *outError = error;
            return nil;
        }
    }
    NSArray<NSImage *> *images = [pasteboard readObjectsForClasses:@[[NSImage class]] options:nil];
    if (images.count > 0) {
        NSBitmapImageRep *rep = WingBitmapRepFromImage(images.firstObject);
        if (rep) {
            NSString *error = nil;
            WingDraftImage *image = WingDraftImageFromBitmapRep(rep, namePrefix, &error);
            if (image) return image;
            if (outError) *outError = error;
            return nil;
        }
    }
    if (outError) *outError = @"That image couldn't be read. Paste a PNG or JPEG image.";
    return nil;
}

static NSArray<WingDraftImage *> *WingMergeDraftImages(NSArray<WingDraftImage *> *first, NSArray<WingDraftImage *> *second) {
    NSMutableArray<WingDraftImage *> *result = [NSMutableArray array];
    NSUInteger total = 0;
    for (NSArray<WingDraftImage *> *list in @[first ?: @[], second ?: @[]]) {
        for (WingDraftImage *image in list) {
            if (result.count >= kWingMaxDraftImages) break;
            NSUInteger bytes = image.byteLength;
            if (bytes == 0 || bytes > kWingMaxImageBytes) continue;
            if (total + bytes > kWingMaxTotalImageBytes) continue;
            [result addObject:image];
            total += bytes;
        }
    }
    return [result copy];
}

@interface WingThumbnailRemoveButton : WingHoverButton
@end

@implementation WingThumbnailRemoveButton
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect circleRect = NSInsetRect(self.bounds, 1.0, 1.0);
    NSBezierPath *circle = [NSBezierPath bezierPathWithOvalInRect:circleRect];
    NSColor *fill = self.pressed ? WingWhite(0.02, 0.96) : (self.hovered ? WingWhite(0.14, 0.96) : WingWhite(0.06, 0.90));
    [fill setFill];
    [circle fill];
    [WingWhite(1.0, 0.30) setStroke];
    circle.lineWidth = 1.0;
    [circle stroke];
    CGFloat centerX = NSMidX(self.bounds);
    CGFloat centerY = NSMidY(self.bounds);
    CGFloat radius = 3.4;
    NSBezierPath *cross = [NSBezierPath bezierPath];
    [cross moveToPoint:NSMakePoint(centerX - radius, centerY - radius)];
    [cross lineToPoint:NSMakePoint(centerX + radius, centerY + radius)];
    [cross moveToPoint:NSMakePoint(centerX - radius, centerY + radius)];
    [cross lineToPoint:NSMakePoint(centerX + radius, centerY - radius)];
    cross.lineWidth = 1.6;
    cross.lineCapStyle = NSLineCapStyleRound;
    [WingWhite(1.0, 0.94) setStroke];
    [cross stroke];
}
@end

@interface WingImageThumbnailView : NSView
@property (nonatomic, strong) WingDraftImage *draftImage;
@property (nonatomic, copy) void (^onRemove)(void);
- (instancetype)initWithDraftImage:(WingDraftImage *)image;
@end

@interface WingImageThumbnailView ()
@property (nonatomic, strong) WingThumbnailRemoveButton *removeButton;
@end

@implementation WingImageThumbnailView
- (instancetype)initWithDraftImage:(WingDraftImage *)image {
    self = [super initWithFrame:NSMakeRect(0.0, 0.0, kWingComposerThumbnailSize, kWingComposerThumbnailSize)];
    if (self) {
        _draftImage = image;
        self.toolTip = image.name;
        _removeButton = [[WingThumbnailRemoveButton alloc] initWithFrame:NSZeroRect];
        _removeButton.target = self;
        _removeButton.action = @selector(removePressed:);
        _removeButton.toolTip = @"Remove image";
        [_removeButton setAccessibilityLabel:[NSString stringWithFormat:@"Remove %@", image.name ?: @"image"]];
        [self addSubview:_removeButton];
        CGFloat size = 20.0;
        _removeButton.frame = NSMakeRect(kWingComposerThumbnailSize - size - 1.0,
                                         kWingComposerThumbnailSize - size - 1.0,
                                         size, size);
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)setFrameSize:(NSSize)newSize {
    [super setFrameSize:newSize];
    if (!self.removeButton) return;
    CGFloat size = 20.0;
    self.removeButton.frame = NSMakeRect(newSize.width - size - 1.0, newSize.height - size - 1.0, size, size);
}
- (void)removePressed:(id)sender {
    (void)sender;
    if (self.onRemove) self.onRemove();
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect imageRect = NSInsetRect(self.bounds, 1.0, 1.0);
    NSBezierPath *clip = [NSBezierPath bezierPathWithRoundedRect:imageRect xRadius:10.0 yRadius:10.0];
    [NSGraphicsContext saveGraphicsState];
    [clip addClip];
    [WingWhite(1.0, 0.06) setFill];
    NSRectFill(imageRect);
    NSImage *image = self.draftImage.previewImage;
    if (image) {
        NSSize size = image.size;
        if (size.width > 0.0 && size.height > 0.0) {
            CGFloat scale = MAX(imageRect.size.width / size.width, imageRect.size.height / size.height);
            NSSize drawSize = NSMakeSize(size.width * scale, size.height * scale);
            NSRect drawRect = NSMakeRect(NSMidX(imageRect) - drawSize.width * 0.5,
                                         NSMidY(imageRect) - drawSize.height * 0.5,
                                         drawSize.width, drawSize.height);
            [image drawInRect:drawRect
                     fromRect:NSZeroRect
                    operation:NSCompositingOperationSourceOver
                     fraction:1.0
               respectFlipped:YES
                        hints:@{NSImageHintInterpolation: @(NSImageInterpolationHigh)}];
        }
    }
    [NSGraphicsContext restoreGraphicsState];
    [WingWhite(1.0, 0.16) setStroke];
    clip.lineWidth = 1.0;
    [clip stroke];
}
@end

@interface WingComposerTextView : NSTextView
@property (nonatomic, copy) void (^onEscape)(void);
@property (nonatomic, copy) BOOL (^onPaste)(void);
@end

@implementation WingComposerTextView
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)paste:(id)sender {
    if (self.onPaste && self.onPaste()) return;
    [super paste:sender];
}
- (void)keyDown:(NSEvent *)event {
    if (event.keyCode == 53) {
        if (self.onEscape) {
            self.onEscape();
            return;
        }
    }
    [super keyDown:event];
}
@end

@interface WingComposerBoxView : NSView
@property (nonatomic, weak) id<NSTextViewDelegate> textDelegate;
@property (nonatomic, strong, readonly) WingComposerTextView *textView;
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, assign, getter=isFocused) BOOL focused;
@property (nonatomic, copy) NSString *placeholderText;
@property (nonatomic, copy) NSArray<WingDraftImage *> *draftImages;
@property (nonatomic, copy) void (^onEscape)(void);
@property (nonatomic, copy) void (^onRemoveImage)(NSUInteger index);
- (CGFloat)preferredHeight;
- (void)refreshLayout;
@end

@interface WingComposerBoxView ()
@property (nonatomic, strong) NSTextField *placeholderLabel;
@property (nonatomic, strong) NSScrollView *scrollView;
@property (nonatomic, strong) WingComposerTextView *textView;
@property (nonatomic, strong) NSMutableArray<WingImageThumbnailView *> *thumbnailViews;
@end

@implementation WingComposerBoxView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _placeholderText = @"Message Wing…";
        _draftImages = @[];
        _thumbnailViews = [NSMutableArray array];

        _placeholderLabel = [[NSTextField alloc] initWithFrame:NSZeroRect];
        _placeholderLabel.editable = NO;
        _placeholderLabel.selectable = NO;
        _placeholderLabel.bordered = NO;
        _placeholderLabel.drawsBackground = NO;
        _placeholderLabel.refusesFirstResponder = YES;
        _placeholderLabel.focusRingType = NSFocusRingTypeNone;
        _placeholderLabel.font = [NSFont systemFontOfSize:14.5 weight:NSFontWeightRegular];
        _placeholderLabel.textColor = WingMutedTextColor();
        _placeholderLabel.stringValue = _placeholderText;
        _placeholderLabel.lineBreakMode = NSLineBreakByTruncatingTail;

        _scrollView = [[WingChatScrollView alloc] initWithFrame:NSZeroRect];
        _scrollView.drawsBackground = NO;
        _scrollView.borderType = NSNoBorder;
        _scrollView.hasVerticalScroller = NO;
        _scrollView.hasHorizontalScroller = NO;
        _scrollView.autohidesScrollers = YES;
        _scrollView.scrollerStyle = NSScrollerStyleOverlay;
        _scrollView.scrollerKnobStyle = NSScrollerKnobStyleLight;
        _scrollView.verticalScrollElasticity = NSScrollElasticityNone;
        _scrollView.horizontalScrollElasticity = NSScrollElasticityNone;
        _scrollView.contentView.drawsBackground = NO;
        [_scrollView.contentView setPostsBoundsChangedNotifications:NO];

        WingComposerTextView *textView = [[WingComposerTextView alloc] initWithFrame:NSMakeRect(0.0, 0.0, 10.0, 32.0)];
        textView.richText = NO;
        textView.importsGraphics = NO;
        textView.allowsUndo = YES;
        textView.editable = YES;
        textView.selectable = YES;
        textView.drawsBackground = NO;
        textView.backgroundColor = [NSColor clearColor];
        textView.textColor = WingStrongTextColor();
        textView.font = [NSFont systemFontOfSize:15.0 weight:NSFontWeightRegular];
        textView.insertionPointColor = _accentColor;
        [textView setAccessibilityLabel:@"Message"];
        textView.textContainerInset = NSMakeSize(0.0, 7.0);
        textView.textContainer.lineFragmentPadding = 0.0;
        textView.textContainer.widthTracksTextView = YES;
        textView.textContainer.heightTracksTextView = NO;
        textView.textContainer.containerSize = NSMakeSize(10.0, CGFLOAT_MAX);
        textView.minSize = NSMakeSize(0.0, 32.0);
        textView.maxSize = NSMakeSize(CGFLOAT_MAX, CGFLOAT_MAX);
        textView.verticallyResizable = YES;
        textView.horizontallyResizable = NO;
        textView.autoresizingMask = NSViewWidthSizable;
        textView.automaticQuoteSubstitutionEnabled = NO;
        textView.automaticDashSubstitutionEnabled = NO;
        textView.automaticTextReplacementEnabled = NO;
        textView.automaticSpellingCorrectionEnabled = NO;
        textView.grammarCheckingEnabled = NO;
        textView.continuousSpellCheckingEnabled = NO;
        textView.smartInsertDeleteEnabled = NO;
        __weak typeof(self) weakSelf = self;
        textView.onEscape = ^{
            WingComposerBoxView *strongSelf = weakSelf;
            if (strongSelf.onEscape) strongSelf.onEscape();
        };
        _textView = textView;
        _scrollView.documentView = textView;
        [self addSubview:_scrollView];
        [self addSubview:_placeholderLabel positioned:NSWindowAbove relativeTo:_scrollView];
        [self refreshLayout];
    }
    return self;
}
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (void)setTextDelegate:(id<NSTextViewDelegate>)textDelegate {
    _textDelegate = textDelegate;
    self.textView.delegate = textDelegate;
}
- (void)setAccentColor:(NSColor *)accentColor {
    if (_accentColor == accentColor || [_accentColor isEqual:accentColor]) return;
    _accentColor = accentColor;
    self.textView.insertionPointColor = accentColor;
    [self setNeedsDisplay:YES];
}
- (void)setFocused:(BOOL)focused {
    if (_focused == focused) return;
    _focused = focused;
    [self setNeedsDisplay:YES];
}
- (void)setPlaceholderText:(NSString *)placeholderText {
    NSString *value = placeholderText ?: @"";
    if ([_placeholderText isEqualToString:value]) return;
    _placeholderText = [value copy];
    self.placeholderLabel.stringValue = _placeholderText;
    [self refreshLayout];
}
- (void)setDraftImages:(NSArray<WingDraftImage *> *)draftImages {
    NSArray<WingDraftImage *> *value = draftImages ?: @[];
    if (_draftImages == value || [_draftImages isEqualToArray:value]) return;
    _draftImages = [value copy];
    for (WingImageThumbnailView *view in self.thumbnailViews) {
        [view removeFromSuperview];
    }
    [self.thumbnailViews removeAllObjects];
    __weak typeof(self) weakSelf = self;
    [value enumerateObjectsUsingBlock:^(WingDraftImage *image, NSUInteger index, BOOL *stop) {
        (void)stop;
        WingImageThumbnailView *thumbnail = [[WingImageThumbnailView alloc] initWithDraftImage:image];
        thumbnail.onRemove = ^{
            WingComposerBoxView *strongSelf = weakSelf;
            if (!strongSelf) return;
            if (strongSelf.onRemoveImage) strongSelf.onRemoveImage(index);
        };
        [self addSubview:thumbnail];
        [self.thumbnailViews addObject:thumbnail];
    }];
    [self refreshLayout];
}
- (NSView *)hitTest:(NSPoint)point {
    NSView *hit = [super hitTest:point];
    if (hit == self.placeholderLabel) return self;
    return hit;
}
- (void)mouseDown:(NSEvent *)event {
    (void)event;
    [self.window makeFirstResponder:self.textView];
}
- (void)setFrameSize:(NSSize)newSize {
    [super setFrameSize:newSize];
    if (self.scrollView) [self refreshLayout];
}
- (void)refreshLayout {
    CGFloat width = self.bounds.size.width;
    CGFloat height = self.bounds.size.height;
    if (width <= 2.0 || height <= 2.0) return;

    CGFloat previewHeight = self.draftImages.count > 0 ? kWingComposerPreviewHeight : 0.0;
    CGFloat textAreaHeight = MAX(10.0, height - 2.0 * kWingComposerPadY - previewHeight);
    NSRect scrollFrame = NSMakeRect(kWingComposerPadX, kWingComposerPadY,
                                    MAX(10.0, width - kWingComposerPadX - kWingComposerRightReserve),
                                    textAreaHeight);
    self.scrollView.frame = scrollFrame;

    if (self.draftImages.count > 0) {
        CGFloat thumbnailSize = kWingComposerThumbnailSize;
        CGFloat gap = 8.0;
        CGFloat previewY = height - kWingComposerPadY - previewHeight + round((previewHeight - thumbnailSize) * 0.5);
        CGFloat x = kWingComposerPadX;
        for (WingImageThumbnailView *thumbnail in self.thumbnailViews) {
            thumbnail.hidden = NO;
            thumbnail.frame = NSMakeRect(x, previewY, thumbnailSize, thumbnailSize);
            x += thumbnailSize + gap;
        }
    } else {
        for (WingImageThumbnailView *thumbnail in self.thumbnailViews) {
            thumbnail.hidden = YES;
        }
    }

    NSTextView *textView = self.textView;
    NSLayoutManager *layoutManager = textView.layoutManager;
    NSTextContainer *textContainer = textView.textContainer;
    CGFloat contentWidth = self.scrollView.contentSize.width;
    if (contentWidth <= 0.0) contentWidth = scrollFrame.size.width;
    CGFloat contentHeight = self.scrollView.contentSize.height;
    if (contentHeight <= 0.0) contentHeight = scrollFrame.size.height;

    if (fabs(textView.frame.size.width - contentWidth) > 0.25) {
        NSSize size = textView.frame.size;
        size.width = contentWidth;
        [textView setFrameSize:size];
    }
    textContainer.containerSize = NSMakeSize(contentWidth, CGFLOAT_MAX);
    [layoutManager ensureLayoutForTextContainer:textContainer];
    NSRect used = [layoutManager usedRectForTextContainer:textContainer];
    CGFloat usedHeight = ceil(used.size.height + 2.0 * textView.textContainerInset.height);
    CGFloat textViewHeight = MAX(contentHeight, usedHeight);
    if (fabs(textView.frame.size.height - textViewHeight) > 0.25 ||
        fabs(textView.frame.size.width - contentWidth) > 0.25) {
        [textView setFrameSize:NSMakeSize(contentWidth, textViewHeight)];
    }

    BOOL needsScroller = usedHeight > contentHeight + 0.5;
    if (self.scrollView.hasVerticalScroller != needsScroller) {
        self.scrollView.hasVerticalScroller = needsScroller;
    }

    self.placeholderLabel.hidden = textView.string.length > 0;
    CGFloat placeholderHeight = 20.0;
    self.placeholderLabel.frame = NSMakeRect(kWingComposerPadX,
                                             kWingComposerPadY + round((textAreaHeight - placeholderHeight) * 0.5),
                                             MAX(10.0, width - kWingComposerPadX - kWingComposerRightReserve), placeholderHeight);

    if (needsScroller && self.window.firstResponder == textView) {
        [textView scrollRangeToVisible:textView.selectedRange];
    }
    [self setNeedsDisplay:YES];
}
- (CGFloat)preferredHeight {
    CGFloat previewHeight = self.draftImages.count > 0 ? kWingComposerPreviewHeight : 0.0;
    NSTextView *textView = self.textView;
    NSLayoutManager *layoutManager = textView.layoutManager;
    NSTextContainer *textContainer = textView.textContainer;
    CGFloat textHeight;
    if (textView.string.length == 0) {
        textHeight = kWingComposerMinHeight;
    } else {
        [layoutManager ensureLayoutForTextContainer:textContainer];
        NSRect used = [layoutManager usedRectForTextContainer:textContainer];
        CGFloat usedHeight = ceil(used.size.height + 2.0 * textView.textContainerInset.height);
        textHeight = MIN(kWingComposerMaxHeight, MAX(kWingComposerMinHeight, usedHeight + 2.0 * kWingComposerPadY));
    }
    return MIN(kWingComposerMaxTotalHeight, MAX(kWingComposerMinHeight, textHeight + previewHeight));
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect roundedRect = NSInsetRect(self.bounds, 0.5, 0.5);
    CGFloat radius = MIN(24.0, roundedRect.size.height * 0.5);
    NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:roundedRect xRadius:radius yRadius:radius];

    // Restrained neutral glass, like the main window's composer.
    [NSGraphicsContext saveGraphicsState];
    [path addClip];
    NSGradient *glass = [[NSGradient alloc] initWithColors:@[
        WingWhite(1.0, 0.085),
        WingWhite(1.0, 0.050),
        WingWhite(1.0, 0.034)
    ]];
    [glass drawInRect:roundedRect angle:-90.0];
    [NSGraphicsContext restoreGraphicsState];

    NSColor *border = self.focused
        ? [(self.accentColor ?: WingRGBA(0.259, 0.522, 0.957, 1.0)) colorWithAlphaComponent:0.50]
        : [WingBodyTextColor() colorWithAlphaComponent:0.22];
    [border setStroke];
    path.lineWidth = self.focused ? 1.2 : 1.0;
    [path stroke];
}
@end

#pragma mark - Transcript

static BOOL WingMarkdownSpace(unichar c) {
    return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

static NSMutableAttributedString *WingInlineMarkdown(NSString *source, NSDictionary<NSAttributedStringKey, id> *baseAttributes);

static NSMutableAttributedString *WingInlineMarkdown(NSString *source, NSDictionary<NSAttributedStringKey, id> *baseAttributes) {
    NSMutableAttributedString *out = [[NSMutableAttributedString alloc] init];
    if (![source isKindOfClass:[NSString class]] || source.length == 0) return out;
    NSUInteger length = source.length;
    NSUInteger index = 0;
    NSFont *baseFont = baseAttributes[NSFontAttributeName] ?: [NSFont systemFontOfSize:14.5 weight:NSFontWeightRegular];
    NSCharacterSet *alphanumeric = [NSCharacterSet alphanumericCharacterSet];

    while (index < length) {
        unichar c = [source characterAtIndex:index];
        if (c == '\\' && index + 1 < length) {
            unichar next = [source characterAtIndex:index + 1];
            if (next == '*' || next == '_' || next == '`' || next == '#' || next == '[' || next == ']' || next == '\\') {
                NSString *escaped = [NSString stringWithCharacters:&next length:1];
                [out appendAttributedString:[[NSAttributedString alloc] initWithString:escaped attributes:baseAttributes]];
                index += 2;
                continue;
            }
        }
        if (c == '`') {
            NSUInteger run = 1;
            while (index + run < length && [source characterAtIndex:index + run] == '`') run++;
            NSString *delimiter = [source substringWithRange:NSMakeRange(index, run)];
            NSRange close = [source rangeOfString:delimiter options:0 range:NSMakeRange(index + run, length - index - run)];
            if (close.location != NSNotFound) {
                NSString *code = [source substringWithRange:NSMakeRange(index + run, close.location - (index + run))];
                NSMutableDictionary *attributes = [baseAttributes mutableCopy];
                attributes[NSFontAttributeName] = WingCodeFont(MIN(13.5, MAX(11.5, baseFont.pointSize - 1.7)), NSFontWeightMedium);
                attributes[NSForegroundColorAttributeName] = WingRGBA(0.90, 0.87, 0.80, 1.0);
                attributes[NSBackgroundColorAttributeName] = WingWhite(1.0, 0.072);
                [out appendAttributedString:[[NSAttributedString alloc] initWithString:code attributes:attributes]];
                index = NSMaxRange(close);
                continue;
            }
        }
        if (c == '*' || c == '_') {
            BOOL canOpen = !(c == '_' && index > 0 && [alphanumeric characterIsMember:[source characterAtIndex:index - 1]]);
            if (canOpen && index + 2 < length &&
                [source characterAtIndex:index + 1] == c && [source characterAtIndex:index + 2] == c) {
                NSString *delimiter = [source substringWithRange:NSMakeRange(index, 3)];
                NSRange close = [source rangeOfString:delimiter options:0 range:NSMakeRange(index + 3, length - index - 3)];
                if (close.location != NSNotFound && close.location > index + 3) {
                    NSString *inner = [source substringWithRange:NSMakeRange(index + 3, close.location - (index + 3))];
                    NSMutableDictionary *attributes = [baseAttributes mutableCopy];
                    NSFont *bold = [NSFont systemFontOfSize:baseFont.pointSize weight:NSFontWeightBold];
                    attributes[NSFontAttributeName] = [[NSFontManager sharedFontManager] convertFont:bold toHaveTrait:NSFontItalicTrait] ?: bold;
                    attributes[NSForegroundColorAttributeName] = WingStrongTextColor();
                    [out appendAttributedString:WingInlineMarkdown(inner, attributes)];
                    index = NSMaxRange(close);
                    continue;
                }
            }
            if (canOpen && index + 1 < length && [source characterAtIndex:index + 1] == c) {
                NSString *delimiter = [source substringWithRange:NSMakeRange(index, 2)];
                NSRange close = [source rangeOfString:delimiter options:0 range:NSMakeRange(index + 2, length - index - 2)];
                if (close.location != NSNotFound && close.location > index + 2) {
                    NSString *inner = [source substringWithRange:NSMakeRange(index + 2, close.location - (index + 2))];
                    NSMutableDictionary *attributes = [baseAttributes mutableCopy];
                    attributes[NSFontAttributeName] = [NSFont systemFontOfSize:baseFont.pointSize weight:NSFontWeightBold];
                    attributes[NSForegroundColorAttributeName] = WingStrongTextColor();
                    [out appendAttributedString:WingInlineMarkdown(inner, attributes)];
                    index = NSMaxRange(close);
                    continue;
                }
            }
            if (canOpen && index + 1 < length && [source characterAtIndex:index + 1] != c &&
                !WingMarkdownSpace([source characterAtIndex:index + 1])) {
                NSRange close = NSMakeRange(NSNotFound, 0);
                NSUInteger cursor = index + 1;
                while (cursor < length) {
                    if ([source characterAtIndex:cursor] == c) {
                        unichar before = [source characterAtIndex:cursor - 1];
                        BOOL boundary = (c != '_') || cursor + 1 >= length || ![alphanumeric characterIsMember:[source characterAtIndex:cursor + 1]];
                        if (!WingMarkdownSpace(before) && boundary) {
                            close = NSMakeRange(cursor, 1);
                            break;
                        }
                    }
                    cursor++;
                }
                if (close.location != NSNotFound && close.location > index + 1) {
                    NSString *inner = [source substringWithRange:NSMakeRange(index + 1, close.location - (index + 1))];
                    NSMutableDictionary *attributes = [baseAttributes mutableCopy];
                    attributes[NSFontAttributeName] = [[NSFontManager sharedFontManager] convertFont:baseFont toHaveTrait:NSFontItalicTrait] ?: baseFont;
                    [out appendAttributedString:WingInlineMarkdown(inner, attributes)];
                    index = close.location + 1;
                    continue;
                }
            }
        }
        NSUInteger start = index;
        index++;
        while (index < length) {
            unichar ch = [source characterAtIndex:index];
            if (ch == '\\' || ch == '`' || ch == '*' || ch == '_') break;
            index++;
        }
        NSString *plain = [source substringWithRange:NSMakeRange(start, index - start)];
        [out appendAttributedString:[[NSAttributedString alloc] initWithString:plain attributes:baseAttributes]];
    }
    return out;
}

static NSAttributedString *WingMarkdownAttributedString(NSString *text, NSFont *bodyFont, NSColor *bodyColor, CGFloat lineSpacing) {
    NSMutableAttributedString *out = [[NSMutableAttributedString alloc] init];
    if (![text isKindOfClass:[NSString class]] || text.length == 0) return out;
    NSString *normalized = [[text stringByReplacingOccurrencesOfString:@"\r\n" withString:@"\n"]
                            stringByReplacingOccurrencesOfString:@"\r" withString:@"\n"];
    NSArray<NSString *> *lines = [normalized componentsSeparatedByString:@"\n"];
    __block BOOL inCodeBlock = NO;

    void (^appendLine)(NSAttributedString *, NSParagraphStyle *) = ^(NSAttributedString *content, NSParagraphStyle *style) {
        NSMutableAttributedString *line = [[NSMutableAttributedString alloc] initWithAttributedString:content ?: [[NSAttributedString alloc] init]];
        if (line.length > 0) [line addAttribute:NSParagraphStyleAttributeName value:style range:NSMakeRange(0, line.length)];
        [line appendAttributedString:[[NSAttributedString alloc] initWithString:@"\n"
                                                                     attributes:@{NSParagraphStyleAttributeName: style}]];
        [out appendAttributedString:line];
    };

    for (NSString *rawLine in lines) {
        NSString *trimmed = [rawLine stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
        if (inCodeBlock) {
            if ([trimmed hasPrefix:@"```"]) {
                inCodeBlock = NO;
                continue;
            }
            NSMutableParagraphStyle *codeParagraph = [[NSMutableParagraphStyle alloc] init];
            codeParagraph.lineSpacing = 2.5;
            codeParagraph.firstLineHeadIndent = 10.0;
            codeParagraph.headIndent = 10.0;
            codeParagraph.lineBreakMode = NSLineBreakByWordWrapping;
            NSDictionary *codeAttributes = @{
                NSFontAttributeName: WingCodeFont(12.5, NSFontWeightRegular),
                NSForegroundColorAttributeName: WingWhite(0.88, 0.92),
                NSBackgroundColorAttributeName: WingWhite(1.0, 0.060),
                NSParagraphStyleAttributeName: codeParagraph
            };
            appendLine([[NSAttributedString alloc] initWithString:rawLine attributes:codeAttributes], codeParagraph);
            continue;
        }
        if ([trimmed hasPrefix:@"```"]) {
            inCodeBlock = YES;
            continue;
        }

        NSUInteger lead = 0;
        while (lead < rawLine.length && ([rawLine characterAtIndex:lead] == ' ' || [rawLine characterAtIndex:lead] == '\t')) lead++;
        NSUInteger hashes = 0;
        while (lead + hashes < rawLine.length && [rawLine characterAtIndex:lead + hashes] == '#') hashes++;
        if (hashes >= 1 && hashes <= 6 && (lead + hashes == rawLine.length || WingMarkdownSpace([rawLine characterAtIndex:lead + hashes]))) {
            NSString *heading = [[rawLine substringFromIndex:lead + hashes] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
            if (heading.length == 0) continue;
            NSMutableParagraphStyle *headingParagraph = [[NSMutableParagraphStyle alloc] init];
            headingParagraph.lineSpacing = 2.5;
            headingParagraph.paragraphSpacing = 4.0;
            headingParagraph.paragraphSpacingBefore = 2.0;
            headingParagraph.lineBreakMode = NSLineBreakByWordWrapping;
            CGFloat headingScale = 1.0;
            if (hashes == 1) headingScale = 1.45;
            else if (hashes == 2) headingScale = 1.25;
            else if (hashes == 3) headingScale = 1.12;
            CGFloat headingSize = MIN(23.0, MAX(bodyFont.pointSize, bodyFont.pointSize * headingScale));
            NSDictionary *attributes = @{
                NSFontAttributeName: [NSFont systemFontOfSize:headingSize weight:NSFontWeightBold],
                NSForegroundColorAttributeName: WingStrongTextColor(),
                NSParagraphStyleAttributeName: headingParagraph
            };
            appendLine(WingInlineMarkdown(heading, attributes), headingParagraph);
            continue;
        }

        if (lead + 1 < rawLine.length &&
            ([rawLine characterAtIndex:lead] == '-' || [rawLine characterAtIndex:lead] == '*' || [rawLine characterAtIndex:lead] == '+') &&
            WingMarkdownSpace([rawLine characterAtIndex:lead + 1])) {
            NSString *item = [[rawLine substringFromIndex:lead + 2] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
            CGFloat indent = 4.0 + MIN((CGFloat)2.0, floor((CGFloat)lead / 2.0)) * 16.0;
            NSMutableParagraphStyle *bulletParagraph = [[NSMutableParagraphStyle alloc] init];
            bulletParagraph.lineSpacing = lineSpacing;
            bulletParagraph.paragraphSpacing = 2.0;
            bulletParagraph.firstLineHeadIndent = indent;
            bulletParagraph.headIndent = indent + 16.0;
            bulletParagraph.tabStops = @[[[NSTextTab alloc] initWithTextAlignment:NSTextAlignmentLeft location:indent + 16.0 options:@{}]];
            bulletParagraph.lineBreakMode = NSLineBreakByWordWrapping;
            NSDictionary *attributes = @{
                NSFontAttributeName: bodyFont,
                NSForegroundColorAttributeName: bodyColor,
                NSParagraphStyleAttributeName: bulletParagraph
            };
            NSMutableAttributedString *line = [[NSMutableAttributedString alloc] initWithString:@"•\t" attributes:attributes];
            [line appendAttributedString:WingInlineMarkdown(item, attributes)];
            appendLine(line, bulletParagraph);
            continue;
        }

        NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
        paragraph.lineSpacing = lineSpacing;
        paragraph.lineBreakMode = NSLineBreakByWordWrapping;
        NSDictionary *attributes = @{
            NSFontAttributeName: bodyFont,
            NSForegroundColorAttributeName: bodyColor,
            NSParagraphStyleAttributeName: paragraph
        };
        if (trimmed.length == 0) {
            appendLine([[NSAttributedString alloc] initWithString:@"" attributes:attributes], paragraph);
        } else {
            appendLine(WingInlineMarkdown(rawLine, attributes), paragraph);
        }
    }
    if (out.length > 0 && [[out string] hasSuffix:@"\n"]) {
        [out deleteCharactersInRange:NSMakeRange(out.length - 1, 1)];
    }
    return out;
}

@interface WingReplyWebView : WKWebView
@end
@implementation WingReplyWebView
- (void)scrollWheel:(NSEvent *)event {
    if (fabs(event.scrollingDeltaY) > fabs(event.scrollingDeltaX))
        [self.enclosingScrollView scrollWheel:event];
    else [super scrollWheel:event];
}
@end

@interface WingReplyHeight : NSObject <WKScriptMessageHandler>
@property (nonatomic, copy) void (^resize)(CGFloat);
@end
@implementation WingReplyHeight
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if ([message.body isKindOfClass:NSNumber.class]) self.resize([message.body doubleValue]);
}
@end

@interface WingBubbleView : NSView <WKNavigationDelegate>
@property (nonatomic, copy) void (^onResize)(void);
@property (nonatomic, copy, readonly) NSString *role;
@property (nonatomic, copy, readonly) NSString *text;
@property (nonatomic, copy, readonly) NSString *provider;
@property (nonatomic, strong) NSColor *accentColor;
- (void)configureWithRole:(NSString *)role text:(NSString *)text provider:(NSString *)provider accent:(NSColor *)accent;
- (NSSize)sizeForMaxWidth:(CGFloat)maxWidth;
@end

@interface WingBubbleView ()
@property (nonatomic, strong) WKWebView *reply;
@property (nonatomic) CGFloat replyHeight;
@property (nonatomic) BOOL ready;
@property (nonatomic, strong) NSTextField *labelField;
@property (nonatomic, strong) NSTextField *textField;
@end

@implementation WingBubbleView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);

        _labelField = [[NSTextField alloc] initWithFrame:NSZeroRect];
        _labelField.editable = NO;
        _labelField.selectable = NO;
        _labelField.bordered = NO;
        _labelField.drawsBackground = NO;
        _labelField.focusRingType = NSFocusRingTypeNone;
        _labelField.maximumNumberOfLines = 1;
        _labelField.lineBreakMode = NSLineBreakByTruncatingTail;
        NSTextFieldCell *labelCell = (NSTextFieldCell *)_labelField.cell;
        labelCell.wraps = NO;
        labelCell.usesSingleLineMode = YES;
        labelCell.lineBreakMode = NSLineBreakByTruncatingTail;
        labelCell.scrollable = NO;
        labelCell.truncatesLastVisibleLine = YES;
        [self addSubview:_labelField];

        _textField = [[NSTextField alloc] initWithFrame:NSZeroRect];
        _textField.editable = NO;
        _textField.selectable = YES;
        _textField.bordered = NO;
        _textField.drawsBackground = NO;
        _textField.focusRingType = NSFocusRingTypeNone;
        _textField.maximumNumberOfLines = 0;
        _textField.lineBreakMode = NSLineBreakByWordWrapping;
        NSTextFieldCell *cell = (NSTextFieldCell *)_textField.cell;
        cell.wraps = YES;
        cell.usesSingleLineMode = NO;
        cell.lineBreakMode = NSLineBreakByWordWrapping;
        cell.scrollable = NO;
        cell.truncatesLastVisibleLine = NO;
        [self addSubview:_textField];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (BOOL)isNotice { return [self.role isEqualToString:@"notice"]; }
- (BOOL)isUser { return [self.role isEqualToString:@"user"]; }
- (CGFloat)labelHeight { return 16.0; }
- (CGFloat)labelGap { return [self isNotice] ? 4.0 : 7.0; }
- (CGFloat)paddingX { return ([self isNotice] || [self isUser]) ? 14.0 : 0.0; }
- (CGFloat)paddingY {
    if ([self isNotice]) return 10.0;
    if ([self isUser]) return 9.0;
    return 0.0;
}
- (void)setAccentColor:(NSColor *)accentColor {
    if (_accentColor == accentColor || [_accentColor isEqual:accentColor]) return;
    _accentColor = accentColor;
    [self setNeedsDisplay:YES];
}
- (void)renderReply {
    if (!self.ready) return;
    NSData *args = [NSJSONSerialization dataWithJSONObject:@[self.text, @NO, WingSchemeID ?: @"tokyo-night"] options:0 error:nil];
    NSString *json = [[NSString alloc] initWithData:args encoding:NSUTF8StringEncoding];
    [self.reply evaluateJavaScript:[NSString stringWithFormat:@"window.renderReply(...%@)", json] completionHandler:nil];
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    self.ready = YES;
    [self renderReply];
}
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    decide(action.request.URL.isFileURL && action.navigationType == WKNavigationTypeOther
           ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    self.ready = NO;
    self.replyHeight = 0;
    self.textField.hidden = NO;
    webView.hidden = YES;
    self.onResize();
    [webView reload];
}
- (void)updateReply {
    BOOL richReply = [self.role isEqualToString:@"assistant"] &&
        ([self.text containsString:@"```"] || [self.text containsString:@"~~~"] ||
         [self.text rangeOfString:@"(?m)^\\s*\\|?\\s*:?-{2,}:?\\s*\\|" options:NSRegularExpressionSearch].location != NSNotFound ||
         [self.text containsString:@"\\("] || [self.text containsString:@"\\["] ||
         [self.text rangeOfString:@"\\$[^\\s$].*?\\$|\\$\\$" options:NSRegularExpressionSearch].location != NSNotFound);
    if (!richReply) {
        [self.reply removeFromSuperview];
        self.reply = nil;
        self.ready = NO;
        self.replyHeight = 0;
        self.textField.hidden = NO;
        return;
    }
    if (self.reply) { [self renderReply]; return; }
    NSURL *page = [NSBundle.mainBundle URLForResource:@"reply" withExtension:@"html"];
    if (!page) page = [NSBundle.mainBundle.executableURL.URLByDeletingLastPathComponent URLByAppendingPathComponent:@"reply.html"];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    WingReplyHeight *handler = [WingReplyHeight new];
    __weak typeof(self) weakSelf = self;
    handler.resize = ^(CGFloat height) {
        WingBubbleView *bubble = weakSelf;
        if (!bubble || height <= 0 || height == bubble.replyHeight) return;
        bubble.replyHeight = height;
        bubble.textField.hidden = YES;
        bubble.reply.hidden = NO;
        bubble.onResize();
    };
    [config.userContentController addScriptMessageHandler:handler name:@"replyHeight"];
    self.reply = [[WingReplyWebView alloc] initWithFrame:self.textField.frame configuration:config];
    self.reply.navigationDelegate = self;
    self.reply.hidden = YES;
    if (@available(macOS 12.0, *)) self.reply.underPageBackgroundColor = WingCanvasColor();
    [self addSubview:self.reply];
    [self.reply loadFileURL:page allowingReadAccessToURL:page.URLByDeletingLastPathComponent];
}
- (void)configureWithRole:(NSString *)role text:(NSString *)text provider:(NSString *)provider accent:(NSColor *)accent {
    _role = [role copy] ?: @"assistant";
    _text = [text copy] ?: @"";
    _provider = [provider copy] ?: @"";
    if (accent) _accentColor = accent;
    BOOL notice = [self isNotice];
    BOOL user = [self isUser];

    NSMutableParagraphStyle *labelParagraph = [[NSMutableParagraphStyle alloc] init];
    labelParagraph.lineBreakMode = NSLineBreakByTruncatingTail;
    labelParagraph.alignment = user ? NSTextAlignmentRight : NSTextAlignmentLeft;
    NSString *labelText = notice ? @"Run status" : (user ? @"You" : WingProviderName(self.provider));
    NSColor *labelColor = notice ? WingNoticeLabelColor() : WingMutedTextColor();
    _labelField.alignment = user ? NSTextAlignmentRight : NSTextAlignmentLeft;
    _labelField.attributedStringValue = [[NSAttributedString alloc] initWithString:labelText attributes:@{
        NSFontAttributeName: [NSFont systemFontOfSize:12.0 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: labelColor,
        NSParagraphStyleAttributeName: labelParagraph
    }];

    if (notice) {
        NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
        paragraph.lineSpacing = 2.5;
        paragraph.lineBreakMode = NSLineBreakByWordWrapping;
        paragraph.alignment = NSTextAlignmentLeft;
        _textField.attributedStringValue = [[NSAttributedString alloc] initWithString:_text attributes:@{
            NSFontAttributeName: [NSFont systemFontOfSize:12.5 weight:NSFontWeightRegular],
            NSForegroundColorAttributeName: WingNoticeTextColor(),
            NSParagraphStyleAttributeName: paragraph
        }];
    } else if (user) {
        NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
        paragraph.lineSpacing = 4.8;
        paragraph.lineBreakMode = NSLineBreakByWordWrapping;
        paragraph.alignment = NSTextAlignmentLeft;
        _textField.attributedStringValue = [[NSAttributedString alloc] initWithString:_text attributes:@{
            NSFontAttributeName: [NSFont systemFontOfSize:15.0 weight:NSFontWeightRegular],
            NSForegroundColorAttributeName: WingStrongTextColor(),
            NSParagraphStyleAttributeName: paragraph
        }];
    } else {
        NSFont *font = [NSFont systemFontOfSize:15.0 weight:NSFontWeightRegular];
        // Don't briefly display (or measure) the raw widget JSON while WebKit loads.
        NSString *fallback = [_text rangeOfString:@"```[ \\t]*a2ui" options:NSRegularExpressionSearch].location != NSNotFound
            ? @"Loading preview…" : _text;
        _textField.attributedStringValue = WingMarkdownAttributedString(fallback, font, WingBodyTextColor(), 5.0);
    }
    [self updateReply];
    [self setNeedsDisplay:YES];
}
- (NSSize)sizeForMaxWidth:(CGFloat)maxWidth {
    maxWidth = MAX(72.0, maxWidth);
    CGFloat padX = [self paddingX];
    CGFloat padY = [self paddingY];
    CGFloat labelH = [self labelHeight];
    CGFloat gap = [self labelGap];
    CGFloat textMaxWidth = MAX(40.0, maxWidth - 2.0 * padX);
    // Measure through the actual label cell so wrapping, spacing, and bounds match rendering.
    NSSize natural = [self.textField sizeThatFits:NSMakeSize(CGFLOAT_MAX, CGFLOAT_MAX)];
    NSSize measured;
    if ([self isNotice]) {
        measured = [self.textField sizeThatFits:NSMakeSize(textMaxWidth, CGFLOAT_MAX)];
    } else if (natural.width <= textMaxWidth + 0.01) {
        measured = natural;
    } else {
        measured = [self.textField sizeThatFits:NSMakeSize(textMaxWidth, CGFLOAT_MAX)];
    }
    if (measured.height <= 0.0) measured.height = natural.height;
    measured.width = ceil(measured.width);
    measured.height = ceil(measured.height);

    CGFloat width;
    CGFloat height;
    if ([self isNotice]) {
        width = maxWidth;
        height = padY + labelH + gap + measured.height + padY + 2.0;
    } else if ([self isUser]) {
        width = MIN(maxWidth, MAX(36.0, measured.width + 2.0 * padX + 1.0));
        CGFloat bubbleHeight = measured.height + 2.0 * padY + 2.0;
        height = labelH + gap + bubbleHeight;
    } else {
        width = maxWidth;
        height = labelH + gap + (self.replyHeight > 0 ? self.replyHeight : measured.height);
    }
    NSSize size = NSMakeSize(ceil(width), ceil(height));
    [self setFrameSize:size];
    return size;
}
- (void)layoutFieldsForSize:(NSSize)size {
    CGFloat labelH = [self labelHeight];
    CGFloat gap = [self labelGap];
    CGFloat padX = [self paddingX];
    CGFloat padY = [self paddingY];
    if ([self isNotice]) {
        CGFloat innerWidth = MAX(0.0, size.width - 2.0 * padX);
        self.labelField.frame = NSMakeRect(padX, padY, innerWidth, labelH);
        CGFloat textY = padY + labelH + gap;
        self.textField.frame = NSMakeRect(padX, textY, innerWidth, MAX(0.0, size.height - textY - padY));
    } else if ([self isUser]) {
        self.labelField.frame = NSMakeRect(0.0, 0.0, MAX(0.0, size.width - 4.0), labelH);
        CGFloat bubbleTop = labelH + gap;
        CGFloat bubbleHeight = MAX(0.0, size.height - bubbleTop);
        self.textField.frame = NSMakeRect(padX, bubbleTop + padY,
                                          MAX(0.0, size.width - 2.0 * padX),
                                          MAX(0.0, bubbleHeight - 2.0 * padY));
    } else {
        self.labelField.frame = NSMakeRect(0.0, 0.0, size.width, labelH);
        CGFloat textY = labelH + gap;
        self.textField.frame = NSMakeRect(0.0, textY, size.width, MAX(0.0, size.height - textY));
        self.reply.frame = self.textField.frame;
    }
}
- (void)setFrameSize:(NSSize)newSize {
    [super setFrameSize:newSize];
    [self layoutFieldsForSize:newSize];
}
- (NSBezierPath *)userBubblePathInRect:(NSRect)rect {
    const CGFloat rTL = 16.0;
    const CGFloat rTR = 16.0;
    const CGFloat rBR = 5.0;
    const CGFloat rBL = 16.0;
    CGFloat minX = NSMinX(rect);
    CGFloat maxX = NSMaxX(rect);
    CGFloat minY = NSMinY(rect);
    CGFloat maxY = NSMaxY(rect);
    NSBezierPath *path = [NSBezierPath bezierPath];
    [path moveToPoint:NSMakePoint(minX + rTL, minY)];
    [path lineToPoint:NSMakePoint(maxX - rTR, minY)];
    [path curveToPoint:NSMakePoint(maxX, minY + rTR)
         controlPoint1:NSMakePoint(maxX - rTR * 0.45, minY)
         controlPoint2:NSMakePoint(maxX, minY + rTR * 0.45)];
    [path lineToPoint:NSMakePoint(maxX, maxY - rBR)];
    [path curveToPoint:NSMakePoint(maxX - rBR, maxY)
         controlPoint1:NSMakePoint(maxX, maxY - rBR * 0.45)
         controlPoint2:NSMakePoint(maxX - rBR * 0.45, maxY)];
    [path lineToPoint:NSMakePoint(minX + rBL, maxY)];
    [path curveToPoint:NSMakePoint(minX, maxY - rBL)
         controlPoint1:NSMakePoint(minX + rBL * 0.45, maxY)
         controlPoint2:NSMakePoint(minX, maxY - rBL * 0.45)];
    [path lineToPoint:NSMakePoint(minX, minY + rTL)];
    [path curveToPoint:NSMakePoint(minX + rTL, minY)
         controlPoint1:NSMakePoint(minX, minY + rTL * 0.45)
         controlPoint2:NSMakePoint(minX + rTL * 0.45, minY)];
    [path closePath];
    return path;
}
- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    if ([self isUser]) {
        CGFloat bubbleTop = [self labelHeight] + [self labelGap];
        NSRect bubbleRect = NSMakeRect(0.0, bubbleTop, self.bounds.size.width,
                                       MAX(0.0, self.bounds.size.height - bubbleTop));
        NSBezierPath *path = [self userBubblePathInRect:NSInsetRect(bubbleRect, 0.5, 0.5)];
        [WingUserBubbleColor() setFill];
        [path fill];
        [WingWhite(1.0, 0.07) setStroke];
        path.lineWidth = 1.0;
        [path stroke];
    } else if ([self isNotice]) {
        NSBezierPath *path = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.bounds, 0.5, 0.5)
                                                             xRadius:10.0 yRadius:10.0];
        [WingRGBA(1.0, 0.667, 0.314, 0.05) setFill];
        [path fill];
        [WingRGBA(1.0, 0.745, 0.471, 0.16) setStroke];
        path.lineWidth = 1.0;
        [path stroke];
    }
}
@end

@interface WingTranscriptView : NSView
@property (nonatomic, strong) NSColor *accentColor;
- (void)updateWithMessages:(NSArray<WingChatMessage *> *)messages
                     width:(CGFloat)width
                 minHeight:(CGFloat)minHeight
                  provider:(NSString *)provider
                    accent:(NSColor *)accent;
@end

@interface WingTranscriptView ()
@property (nonatomic, copy) void (^onResize)(void);
@property (nonatomic, copy) NSArray<WingChatMessage *> *messages;
@property (nonatomic, strong) NSMutableArray<WingBubbleView *> *bubbles;
@property (nonatomic, strong) WingLogoView *emptyLogo;
@property (nonatomic, strong) NSTextField *emptyLabel;
@property (nonatomic, copy) NSString *provider;
@property (nonatomic, assign) CGFloat contentWidth;
@property (nonatomic, assign) CGFloat minHeight;
@end

@implementation WingTranscriptView
- (instancetype)initWithFrame:(NSRect)frameRect {
    self = [super initWithFrame:frameRect];
    if (self) {
        _messages = @[];
        _bubbles = [NSMutableArray array];
        _accentColor = WingRGBA(0.259, 0.522, 0.957, 1.0);
        _provider = @"";
        _contentWidth = -1.0;
        _minHeight = -1.0;
        [self setAccessibilityLabel:@"Chat transcript"];

        _emptyLogo = [[WingLogoView alloc] initWithFrame:NSZeroRect];
        _emptyLogo.alphaValue = 0.92;
        [_emptyLogo setAccessibilityElement:NO];
        [self addSubview:_emptyLogo];

        _emptyLabel = [[NSTextField alloc] initWithFrame:NSZeroRect];
        _emptyLabel.editable = NO;
        _emptyLabel.selectable = NO;
        _emptyLabel.bordered = NO;
        _emptyLabel.drawsBackground = NO;
        _emptyLabel.refusesFirstResponder = YES;
        _emptyLabel.focusRingType = NSFocusRingTypeNone;
        _emptyLabel.maximumNumberOfLines = 0;
        NSTextFieldCell *cell = (NSTextFieldCell *)_emptyLabel.cell;
        cell.wraps = YES;
        cell.usesSingleLineMode = NO;
        cell.lineBreakMode = NSLineBreakByWordWrapping;
        cell.alignment = NSTextAlignmentCenter;
        NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
        paragraph.alignment = NSTextAlignmentCenter;
        paragraph.lineSpacing = 4.0;
        NSMutableAttributedString *emptyText = [[NSMutableAttributedString alloc] initWithString:@"Start a conversation\n" attributes:@{
            NSFontAttributeName: [NSFont systemFontOfSize:16.0 weight:NSFontWeightSemibold],
            NSForegroundColorAttributeName: WingStrongTextColor(),
            NSParagraphStyleAttributeName: paragraph
        }];
        [emptyText appendAttributedString:[[NSAttributedString alloc] initWithString:@"Type below to ask Wing anything." attributes:@{
            NSFontAttributeName: [NSFont systemFontOfSize:12.5 weight:NSFontWeightRegular],
            NSForegroundColorAttributeName: WingMutedTextColor(),
            NSParagraphStyleAttributeName: paragraph
        }]];
        _emptyLabel.attributedStringValue = emptyText;
        [self addSubview:_emptyLabel];
    }
    return self;
}
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return NO; }
- (void)setAccentColor:(NSColor *)accentColor {
    if (_accentColor == accentColor || [_accentColor isEqual:accentColor]) return;
    _accentColor = accentColor;
    for (WingBubbleView *bubble in self.bubbles) {
        bubble.accentColor = accentColor;
    }
}
- (WingBubbleView *)makeBubbleForMessage:(WingChatMessage *)message {
    WingBubbleView *bubble = [[WingBubbleView alloc] initWithFrame:NSZeroRect];
    __weak typeof(self) weakSelf = self;
    bubble.onResize = ^{
        WingTranscriptView *view = weakSelf;
        [view relayoutBubbles];
        if (view.onResize) view.onResize();
    };
    [bubble configureWithRole:message.role text:message.text provider:self.provider accent:self.accentColor];
    [self addSubview:bubble];
    return bubble;
}
- (void)rebuildBubblesForMessages:(NSArray<WingChatMessage *> *)messages {
    for (WingBubbleView *bubble in self.bubbles) {
        [bubble removeFromSuperview];
    }
    [self.bubbles removeAllObjects];
    for (WingChatMessage *message in messages) {
        [self.bubbles addObject:[self makeBubbleForMessage:message]];
    }
}
- (void)relayoutBubbles {
    CGFloat width = MAX(1.0, self.contentWidth);
    CGFloat inset = 22.0;
    CGFloat y = 20.0;
    CGFloat spacing = 22.0;
    CGFloat contentWidth = MAX(80.0, width - inset * 2.0);
    BOOL first = YES;
    for (WingBubbleView *bubble in self.bubbles) {
        if (!first) y += spacing;
        CGFloat maxBubbleWidth = contentWidth;
        if ([bubble.role isEqualToString:@"user"]) {
            maxBubbleWidth = MAX(80.0, floor(contentWidth * 0.84));
        }
        NSSize size = [bubble sizeForMaxWidth:maxBubbleWidth];
        CGFloat x = inset;
        if ([bubble.role isEqualToString:@"user"]) {
            x = width - inset - size.width;
        }
        bubble.frame = NSMakeRect(round(x), round(y), size.width, size.height);
        y += size.height;
        first = NO;
    }
    CGFloat naturalHeight = self.bubbles.count > 0 ? (y + 20.0) : 0.0;
    CGFloat canvasHeight = MAX(self.minHeight, MAX(naturalHeight, 1.0));
    if (fabs(self.frame.size.width - width) > 0.25 || fabs(self.frame.size.height - canvasHeight) > 0.25) {
        NSRect frame = self.frame;
        frame.size = NSMakeSize(width, canvasHeight);
        [super setFrameSize:frame.size];
    }

    BOOL empty = self.bubbles.count == 0;
    self.emptyLogo.hidden = !empty;
    self.emptyLabel.hidden = !empty;
    if (empty) {
        CGFloat viewportCenter = (self.minHeight > 0.0 ? self.minHeight : 320.0) * 0.5;
        CGFloat blockHeight = 44.0 + 14.0 + 48.0;
        CGFloat top = MAX(16.0, round(viewportCenter - blockHeight * 0.5));
        self.emptyLogo.frame = NSMakeRect(round((width - 44.0) * 0.5), top, 44.0, 44.0);
        self.emptyLabel.frame = NSMakeRect(20.0, top + 44.0 + 14.0, MAX(1.0, width - 40.0), 48.0);
    }
}
- (void)updateWithMessages:(NSArray<WingChatMessage *> *)messages
                     width:(CGFloat)width
                 minHeight:(CGFloat)minHeight
                  provider:(NSString *)provider
                    accent:(NSColor *)accent {
    width = MAX(1.0, width);
    minHeight = MAX(0.0, minHeight);
    BOOL widthChanged = fabs(width - self.contentWidth) > 0.25;
    BOOL heightChanged = fabs(minHeight - self.minHeight) > 0.25;
    self.contentWidth = width;
    self.minHeight = minHeight;
    NSString *providerValue = provider ?: @"";
    BOOL providerChanged = ![self.provider isEqualToString:providerValue];
    if (providerChanged) self.provider = providerValue;
    if (accent && ![self.accentColor isEqual:accent]) {
        self.accentColor = accent;
    }

    NSArray<WingChatMessage *> *newMessages = messages ?: @[];
    NSArray<WingChatMessage *> *oldMessages = self.messages;
    if (providerChanged) {
        [self rebuildBubblesForMessages:newMessages];
        self.messages = [newMessages copy];
        [self relayoutBubbles];
        return;
    }
    BOOL needsRelayout = widthChanged || heightChanged;
    BOOL structuralChange = NO;

    if (newMessages.count == oldMessages.count) {
        if (newMessages.count > 0) {
            BOOL othersSame = YES;
            for (NSUInteger index = 0; index + 1 < oldMessages.count; index++) {
                if (![newMessages[index] isEqualToMessage:oldMessages[index]]) {
                    othersSame = NO;
                    break;
                }
            }
            if (othersSame && self.bubbles.count == oldMessages.count) {
                WingChatMessage *newLast = newMessages.lastObject;
                WingChatMessage *oldLast = oldMessages.lastObject;
                if (![newLast isEqualToMessage:oldLast]) {
                    WingBubbleView *lastBubble = self.bubbles.lastObject;
                    [lastBubble configureWithRole:newLast.role text:newLast.text provider:self.provider accent:self.accentColor];
                    needsRelayout = YES;
                }
            } else {
                [self rebuildBubblesForMessages:newMessages];
                structuralChange = YES;
            }
        }
    } else if (newMessages.count == oldMessages.count + 1 && self.bubbles.count == oldMessages.count) {
        BOOL allSame = YES;
        for (NSUInteger index = 0; index < oldMessages.count; index++) {
            if (![newMessages[index] isEqualToMessage:oldMessages[index]]) {
                allSame = NO;
                break;
            }
        }
        if (allSame) {
            WingChatMessage *last = newMessages.lastObject;
            [self.bubbles addObject:[self makeBubbleForMessage:last]];
            needsRelayout = YES;
        } else {
            [self rebuildBubblesForMessages:newMessages];
            structuralChange = YES;
        }
    } else {
        [self rebuildBubblesForMessages:newMessages];
        structuralChange = YES;
    }
    self.messages = [newMessages copy];
    if (needsRelayout || structuralChange || self.bubbles.count != oldMessages.count ||
        fabs(self.frame.size.width - width) > 0.25) {
        [self relayoutBubbles];
    }
}
@end

#pragma mark - Controller

@interface WingPanelController : NSObject <NSWindowDelegate, NSTextViewDelegate>
+ (instancetype)sharedController;
- (void)toggleQuickChat;
- (void)disableQuakeChat;
- (void)startIfNeeded;
- (void)applySnapshotJSON:(NSString *)json;
@end

@interface WingPanelController ()
@property (nonatomic, assign) BOOL started;
@property (nonatomic, assign) BOOL built;
@property (nonatomic, strong) WingSnapshot *snapshot;
@property (nonatomic, assign) BOOL hasSnapshot;

// Dock / edge panel
@property (nonatomic, strong) WingPassivePanel *handlePanel;
@property (nonatomic, strong) WingEdgeHandleView *handleView;
@property (nonatomic, assign) CGFloat dockHandlePosition;
@property (nonatomic, assign) CGFloat handleDragStartY;
@property (nonatomic, assign) BOOL handleDragging;

// Chat panel
@property (nonatomic, strong) WingChatPanel *chatPanel;
@property (nonatomic, strong) WingChatRootView *chatRoot;
@property (nonatomic, strong) WingLogoView *logoView;
@property (nonatomic, strong) NSTextField *titleLabel;
@property (nonatomic, strong) NSTextField *subtitleLabel;
@property (nonatomic, strong) WingPillButton *chatsButton;
@property (nonatomic, strong) WingIconButton *composeButton;
@property (nonatomic, strong) WingIconButton *pinButton;
@property (nonatomic, strong) WingIconButton *openButton;
@property (nonatomic, strong) WingIconButton *closeButton;
@property (nonatomic, strong) NSScrollView *scrollView;
@property (nonatomic, strong) WingTranscriptView *transcriptView;
@property (nonatomic, strong) WingPillButton *jumpButton;
@property (nonatomic, strong) WingComposerBoxView *composerBox;
@property (nonatomic, strong) WingActionButton *sendButton;
@property (nonatomic, strong) NSTextField *statusLabel;
@property (nonatomic, strong) WingSwitcherView *switcherView;

// Notch panel
@property (nonatomic, strong) WingPassivePanel *notchPanel;
@property (nonatomic, strong) WingNotchView *notchView;
@property (nonatomic, assign) BOOL notchAvailable;
@property (nonatomic, assign) BOOL completionTransient;

// Appearance / behavior state
@property (nonatomic, strong) NSColor *accentColor;
@property (nonatomic, copy) NSString *accentHex;
@property (nonatomic, assign) BOOL chatVisible;
@property (nonatomic, assign) BOOL quickChat;
@property (nonatomic, strong) NSScreen *quickScreen;
@property (nonatomic, strong) NSTimer *quickAnimation;
@property (nonatomic, strong) NSPopUpButton *providerPicker;
@property (nonatomic, strong) NSPopUpButton *modelPicker;
@property (nonatomic, assign) BOOL pinned;
@property (nonatomic, assign) BOOL stopRequested;
@property (nonatomic, assign) BOOL stickToBottom;
@property (nonatomic, copy) NSString *localError;
@property (nonatomic, strong) WingPendingSend *pendingSend;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *drafts;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSMutableArray<WingDraftImage *> *> *draftImages;
@property (nonatomic, copy) NSString *draftKey;
@property (nonatomic, assign) BOOL statusRowVisible;
@property (nonatomic, assign) CGFloat composerHeight;
@property (nonatomic, assign) NSUInteger tokenCounter;
@property (nonatomic, assign) NSUInteger imageCounter;
@property (nonatomic, assign) NSInteger scrollGuard;
@property (nonatomic, assign) CGFloat lastClipOriginY;
@property (nonatomic, assign) BOOL collapseForce;
@property (nonatomic, assign) BOOL layingOutChat;
@property (nonatomic, assign) BOOL buildingChat;
@property (nonatomic, assign) BOOL chatsSwitcherVisible;
@property (nonatomic, assign) BOOL pinButtonShownPinned;
@property (nonatomic, assign) BOOL pinButtonHasAppearance;

// Timers
@property (nonatomic, strong) NSTimer *hoverTimer;
@property (nonatomic, strong) NSTimer *collapseTimer;
@property (nonatomic, strong) NSTimer *completionTimer;
@property (nonatomic, strong) NSTimer *spinnerTimer;
@property (nonatomic, strong) NSTimer *ackTimer;
@property (nonatomic, assign) CGFloat spinnerAngle;

- (NSString *)imageProviderError;
- (NSArray<WingDraftImage *> *)currentDraftImages;
- (NSMutableArray<WingDraftImage *> *)mutableDraftImagesForCurrentChat;
- (void)syncComposerImagesAndLayout;
- (void)removeDraftImageAtIndex:(NSUInteger)index;
- (BOOL)pasteImageFromPasteboard;
@end

// Register only the chosen chord; no global keyboard monitor or Input Monitoring permission.
static EventHotKeyRef WingHotKey;
static EventHotKeyID WingHotKeyID = { 'WgQC', 0 };
static BOOL WingHotKeyDown;

static OSStatus WingHotKeyEvent(EventHandlerCallRef next, EventRef event, void *context) {
    (void)next;
    (void)context;
    EventHotKeyID key;
    if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(key), NULL, &key) != noErr ||
        key.signature != WingHotKeyID.signature || key.id != WingHotKeyID.id) return eventNotHandledErr;
    BOOL pressed = GetEventKind(event) == kEventHotKeyPressed;
    if (WingHotKey && pressed && !WingHotKeyDown) [[WingPanelController sharedController] toggleQuickChat];
    WingHotKeyDown = pressed;
    return noErr;
}

int32_t wing_set_shortcut(uint32_t key, uint32_t modifiers) {
    if (![NSThread isMainThread]) {
        __block int32_t result;
        dispatch_sync(dispatch_get_main_queue(), ^{ result = wing_set_shortcut(key, modifiers); });
        return result;
    }
    static EventHandlerRef handler;
    static UInt32 previousKey, previousModifiers;
    if (!modifiers) {
        if (WingHotKey) {
            OSStatus status = UnregisterEventHotKey(WingHotKey);
            if (status != noErr) return status;
            WingHotKey = NULL;
        }
        WingHotKeyDown = NO;
        [[WingPanelController sharedController] disableQuakeChat];
        return noErr;
    }
    if (!handler) {
        EventTypeSpec events[] = {{kEventClassKeyboard, kEventHotKeyPressed}, {kEventClassKeyboard, kEventHotKeyReleased}};
        OSStatus status = InstallApplicationEventHandler(WingHotKeyEvent, 2, events, NULL, &handler);
        if (status != noErr) return status;
    }
    if (WingHotKey && key == previousKey && modifiers == previousModifiers) return noErr;
    // Keep the working binding if macOS rejects its replacement.
    EventHotKeyID candidate = { WingHotKeyID.signature, WingHotKeyID.id + 1 };
    EventHotKeyRef replacement = NULL;
    OSStatus status = RegisterEventHotKey(key, modifiers, candidate, GetApplicationEventTarget(), kEventHotKeyExclusive, &replacement);
    if (status != noErr) return status;
    if (WingHotKey) UnregisterEventHotKey(WingHotKey);
    WingHotKey = replacement;
    WingHotKeyID = candidate;
    WingHotKeyDown = NO;
    previousKey = key;
    previousModifiers = modifiers;
    return noErr;
}

@implementation WingPanelController

+ (instancetype)sharedController {
    static WingPanelController *controller = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        controller = [[WingPanelController alloc] init];
    });
    return controller;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _snapshot = [[WingSnapshot alloc] init];
        _hasSnapshot = NO;
        _accentHex = @"#4285f4";
        _accentColor = WingAccentFromHex(_accentHex);
        _dockHandlePosition = WingStoredDockHandlePosition();
        _handleDragStartY = 0.0;
        _handleDragging = NO;
        _composerHeight = 48.0;
        _drafts = [NSMutableDictionary dictionary];
        _draftImages = [NSMutableDictionary dictionary];
        _draftKey = @"";
        _statusRowVisible = NO;
        _stickToBottom = YES;
        _pinned = NO;
        _chatVisible = NO;
        _chatsSwitcherVisible = NO;
        _stopRequested = NO;
        _completionTransient = NO;
        _notchAvailable = NO;
        _tokenCounter = 0;
        _imageCounter = 0;
        _scrollGuard = 0;
    }
    return self;
}

- (void)dealloc {
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    [[[NSWorkspace sharedWorkspace] notificationCenter] removeObserver:self];
    [_hoverTimer invalidate];
    [_collapseTimer invalidate];
    [_completionTimer invalidate];
    [_spinnerTimer invalidate];
    [_ackTimer invalidate];
    [_quickAnimation invalidate];
}

#pragma mark Lifecycle

- (void)startIfNeeded {
    if (self.started) return;
    self.started = YES;
    [NSApplication sharedApplication];
    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(screenParametersChanged:)
                                                 name:NSApplicationDidChangeScreenParametersNotification
                                               object:nil];
    [[[NSWorkspace sharedWorkspace] notificationCenter] addObserver:self
                                                          selector:@selector(screenParametersChanged:)
                                                              name:NSWorkspaceActiveSpaceDidChangeNotification
                                                            object:nil];
    [self buildPanels];
    self.built = YES;
    [self applyAccentColor:self.accentColor];
    [self layoutAllPanelsForce:YES];
    [self refreshHeaderUI];
    [self refreshComposerUI];
    [self refreshTranscriptForceStick:YES];
    [self refreshNotch];
    [self updateHandleAppearance];
}

- (NSTimer *)scheduleTimerWithInterval:(NSTimeInterval)interval selector:(SEL)selector repeats:(BOOL)repeats {
    NSTimer *timer = [NSTimer timerWithTimeInterval:interval target:self selector:selector userInfo:nil repeats:repeats];
    timer.tolerance = repeats ? 0.0 : interval * 0.12;
    [[NSRunLoop mainRunLoop] addTimer:timer forMode:NSRunLoopCommonModes];
    return timer;
}

- (void)cancelHoverTimer {
    [self.hoverTimer invalidate];
    self.hoverTimer = nil;
}

- (void)cancelCollapseTimer {
    [self.collapseTimer invalidate];
    self.collapseTimer = nil;
    self.collapseForce = NO;
}

- (void)cancelAckTimer {
    [self.ackTimer invalidate];
    self.ackTimer = nil;
}

- (void)stopSpinner {
    [self.spinnerTimer invalidate];
    self.spinnerTimer = nil;
}

- (void)startSpinner {
    if (self.spinnerTimer) return;
    self.spinnerAngle = 0.0;
    self.notchView.spinnerAngle = 0.0;
    self.handleView.spinnerAngle = 0.0;
    self.spinnerTimer = [self scheduleTimerWithInterval:(1.0 / 30.0) selector:@selector(spinnerTimerFired) repeats:YES];
}

#pragma mark Panel construction

- (void)buildPanels {
    [self buildHandlePanel];
    [self buildChatPanel];
    [self buildNotchPanel];
}

- (void)buildHandlePanel {
    CGFloat width = 34.0;
    CGFloat height = 68.0;
    WingEdgeHandleView *view = [[WingEdgeHandleView alloc] initWithFrame:NSMakeRect(0.0, 0.0, width, height)];
    view.accentColor = self.accentColor;
    __weak typeof(self) weakSelf = self;
    view.dockOnLeft = [self.snapshot.dockSide isEqualToString:@"left"];
    view.onClick = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleViewClicked];
    };
    view.onHoverChanged = ^(BOOL inside) {
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleHoverChanged:inside];
    };
    view.onPressBegan = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf cancelHoverTimer];
        [strongSelf cancelCollapseTimer];
    };
    view.onDragBegan = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleDragBegan];
    };
    view.onDragMoved = ^(CGFloat deltaY) {
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleDragMoved:deltaY];
    };
    view.onDragEnded = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleDragEnded];
    };
    WingPassivePanel *panel = [[WingPassivePanel alloc] initWithContentRect:NSMakeRect(0.0, 0.0, width, height)
                                                                  styleMask:(NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel)
                                                                    backing:NSBackingStoreBuffered
                                                                      defer:NO];
    WingConfigurePanel(panel, NSStatusWindowLevel, NO, NO);
    panel.contentView = view;
    self.handlePanel = panel;
    self.handleView = view;
}

- (WingIconButton *)makeIconButtonWithSymbol:(NSString *)symbol
                                     fallback:(NSString *)fallback
                                        label:(NSString *)label
                                       action:(SEL)action {
    WingIconButton *button = [[WingIconButton alloc] initWithFrame:NSMakeRect(0.0, 0.0, 28.0, 28.0)];
    [button setSymbolNamed:symbol fallback:fallback];
    [button setTintColor:WingWhite(0.86, 0.92)];
    button.toolTip = label;
    [button setAccessibilityLabel:label];
    button.target = self;
    button.action = action;
    return button;
}

- (void)buildChatPanel {
    self.buildingChat = YES;
    CGRect initialRect = NSMakeRect(0.0, 0.0, 420.0, 620.0);
    WingChatRootView *root = [[WingChatRootView alloc] initWithFrame:initialRect];
    root.accentColor = self.accentColor;

    self.logoView = [[WingLogoView alloc] initWithFrame:NSZeroRect];
    [self.logoView setAccessibilityElement:NO];
    [root addSubview:self.logoView];

    self.titleLabel = WingMakeLabel([NSFont systemFontOfSize:14.0 weight:NSFontWeightSemibold], WingStrongTextColor());
    self.titleLabel.stringValue = @"New chat";
    [root addSubview:self.titleLabel];

    self.subtitleLabel = WingMakeLabel([NSFont systemFontOfSize:11.5 weight:NSFontWeightRegular], WingMutedTextColor());
    [root addSubview:self.subtitleLabel];
    self.providerPicker = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];
    self.modelPicker = [[NSPopUpButton alloc] initWithFrame:NSZeroRect pullsDown:NO];
    for (NSPopUpButton *picker in @[self.providerPicker, self.modelPicker]) {
        picker.hidden = YES;
        picker.controlSize = NSControlSizeSmall;
        picker.font = [NSFont systemFontOfSize:12 weight:NSFontWeightMedium];
        picker.target = self;
        picker.action = @selector(quakePickerChanged:);
        [picker setAccessibilityLabel:picker == self.modelPicker ? @"Chat model" : @"Chat provider"];
        [root addSubview:picker];
    }

    self.chatsButton = [[WingPillButton alloc] initWithTitle:@"Chats"];
    self.chatsButton.focusable = YES;
    self.chatsButton.refusesFirstResponder = NO;
    self.chatsButton.accentColor = self.accentColor;
    self.chatsButton.toolTip = @"Chats (⌘K)";
    self.chatsButton.keyEquivalent = @"k";
    self.chatsButton.keyEquivalentModifierMask = NSEventModifierFlagCommand;
    [self.chatsButton setAccessibilityLabel:@"Chats"];
    [self.chatsButton setAccessibilityHelp:@"Open the chat switcher"];
    self.chatsButton.target = self;
    self.chatsButton.action = @selector(chatsPressed:);
    [root addSubview:self.chatsButton];

    self.composeButton = [self makeIconButtonWithSymbol:@"square.and.pencil" fallback:@"+" label:@"New chat" action:@selector(newChatPressed:)];
    self.pinButton = [self makeIconButtonWithSymbol:@"pin" fallback:@"◇" label:@"Pin panel" action:@selector(togglePinPressed:)];
    self.openButton = [self makeIconButtonWithSymbol:@"arrow.up.forward.square" fallback:@"↗" label:@"Open Wing" action:@selector(openWingPressed:)];
    self.closeButton = [self makeIconButtonWithSymbol:@"xmark" fallback:@"✕" label:@"Close panel" action:@selector(closePanelPressed:)];
    [root addSubview:self.composeButton];
    [root addSubview:self.pinButton];
    [root addSubview:self.openButton];
    [root addSubview:self.closeButton];

    self.scrollView = [[WingChatScrollView alloc] initWithFrame:NSZeroRect];
    self.scrollView.drawsBackground = NO;
    self.scrollView.borderType = NSNoBorder;
    self.scrollView.hasVerticalScroller = YES;
    self.scrollView.hasHorizontalScroller = NO;
    self.scrollView.scrollerStyle = NSScrollerStyleOverlay;
    self.scrollView.autohidesScrollers = NO;
    self.scrollView.scrollerKnobStyle = NSScrollerKnobStyleLight;
    WingOverlayScroller *scroller = [[WingOverlayScroller alloc] initWithFrame:NSMakeRect(0.0, 0.0, 8.0, 10.0)];
    scroller.controlSize = NSControlSizeSmall;
    self.scrollView.verticalScroller = scroller;
    self.scrollView.verticalScrollElasticity = NSScrollElasticityAutomatic;
    self.scrollView.horizontalScrollElasticity = NSScrollElasticityNone;
    self.scrollView.contentView.drawsBackground = NO;
    self.scrollView.contentView.postsBoundsChangedNotifications = YES;
    self.transcriptView = [[WingTranscriptView alloc] initWithFrame:NSMakeRect(0.0, 0.0, 420.0, 420.0)];
    __weak typeof(self) weakPanel = self;
    self.transcriptView.onResize = ^{
        if (weakPanel.stickToBottom) [weakPanel scrollTranscriptToBottomAnimated:NO];
        else [weakPanel updateJumpButton];
    };
    self.transcriptView.accentColor = self.accentColor;
    self.scrollView.documentView = self.transcriptView;
    [root addSubview:self.scrollView];

    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(clipViewBoundsDidChange:)
                                                 name:NSViewBoundsDidChangeNotification
                                               object:self.scrollView.contentView];

    self.jumpButton = [[WingPillButton alloc] initWithTitle:@"Jump to latest"];
    self.jumpButton.accentColor = self.accentColor;
    self.jumpButton.target = self;
    self.jumpButton.action = @selector(jumpToLatestPressed:);
    self.jumpButton.hidden = YES;
    [root addSubview:self.jumpButton];

    self.composerBox = [[WingComposerBoxView alloc] initWithFrame:NSMakeRect(0.0, 0.0, 392.0, 48.0)];
    self.composerBox.accentColor = self.accentColor;
    self.composerBox.textDelegate = self;
    __weak typeof(self) weakSelf = self;
    self.composerBox.onEscape = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf closeChatPanel];
    };
    self.composerBox.textView.onPaste = ^BOOL{
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf) return NO;
        return [strongSelf pasteImageFromPasteboard];
    };
    self.composerBox.onRemoveImage = ^(NSUInteger index) {
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf) return;
        [strongSelf removeDraftImageAtIndex:index];
    };
    [root addSubview:self.composerBox];

    self.statusLabel = WingMakeLabel([NSFont systemFontOfSize:11.5 weight:NSFontWeightMedium], WingMutedTextColor());
    self.statusLabel.lineBreakMode = NSLineBreakByTruncatingTail;
    self.statusLabel.hidden = YES;
    [root addSubview:self.statusLabel];

    self.sendButton = [[WingActionButton alloc] initWithFrame:NSMakeRect(0.0, 0.0, 32.0, 32.0)];
    self.sendButton.style = WingActionButtonStyleSend;
    self.sendButton.accentColor = self.accentColor;
    self.sendButton.inkColor = WingInkForAccent(self.accentColor);
    self.sendButton.target = self;
    self.sendButton.action = @selector(sendOrStopPressed:);
    self.sendButton.toolTip = @"Send message";
    [self.sendButton setAccessibilityLabel:@"Send message"];
    [root addSubview:self.sendButton];

    self.switcherView = [[WingSwitcherView alloc] initWithFrame:NSZeroRect];
    self.switcherView.hidden = YES;
    self.switcherView.onBack = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf setChatsSwitcherVisible:NO focusComposer:YES];
    };
    self.switcherView.onSelectChat = ^(NSString *chatID) {
        WingPanelController *strongSelf = weakSelf;
        [strongSelf switchToChatFromSwitcher:chatID];
    };
    [root addSubview:self.switcherView];

    WingChatPanel *panel = [[WingChatPanel alloc] initWithContentRect:initialRect
                                                             styleMask:(NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel)
                                                               backing:NSBackingStoreBuffered
                                                                 defer:NO];
    WingConfigurePanel(panel, NSStatusWindowLevel, YES, NO);
    panel.delegate = self;
    panel.onCancel = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf handleCancelRequest];
    };
    panel.onShowChats = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf toggleChatsSwitcher];
    };
    panel.onPasteImage = ^BOOL{
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf) return NO;
        return [strongSelf pasteImageFromPasteboard];
    };
    panel.onKeyDown = ^BOOL(NSEvent *event) {
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf || !strongSelf.chatsSwitcherVisible) return NO;
        return [strongSelf.switcherView handleKeyEvent:event];
    };
    panel.contentView = root;
    self.chatPanel = panel;
    self.chatRoot = root;

    root.onResize = ^{
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf || !strongSelf.built || strongSelf.buildingChat) return;
        [strongSelf layoutChatContent];
        [strongSelf refreshTranscriptForceStick:NO];
    };
    root.onMouseEntered = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf cancelCollapseTimer];
    };
    root.onMouseExited = ^{
        WingPanelController *strongSelf = weakSelf;
        [strongSelf scheduleCollapseIfNeeded];
    };

    self.buildingChat = NO;
}

- (void)buildNotchPanel {
    WingNotchView *view = [[WingNotchView alloc] initWithFrame:NSMakeRect(0.0, 0.0, 356.0, 42.0)];
    view.accentColor = self.accentColor;
    WingPassivePanel *panel = [[WingPassivePanel alloc] initWithContentRect:NSMakeRect(0.0, 0.0, 356.0, 42.0)
                                                                   styleMask:(NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel)
                                                                     backing:NSBackingStoreBuffered
                                                                       defer:NO];
    WingConfigurePanel(panel, NSStatusWindowLevel + 1, NO, YES);
    panel.contentView = view;
    self.notchPanel = panel;
    self.notchView = view;
}

#pragma mark Screens and layout

- (NSScreen *)dockScreen {
    NSArray<NSScreen *> *screens = [NSScreen screens];
    if (screens.count > 0) return screens.firstObject;
    return [NSScreen mainScreen];
}

- (void)layoutDockPanelsForce:(BOOL)force {
    if (!self.built) return;
    NSScreen *screen = [self dockScreen];
    if (!screen) return;
    NSRect visible = screen.visibleFrame;
    BOOL onLeft = [self.snapshot.dockSide isEqualToString:@"left"];
    self.handleView.dockOnLeft = onLeft;

    const CGFloat handleWidth = 34.0;
    const CGFloat handleHeight = 68.0;
    CGFloat travel = visible.size.height - handleHeight;
    CGFloat normalized = MIN(MAX(self.dockHandlePosition, 0.0), 1.0);
    CGFloat handleY = travel > 0.0
        ? round(NSMinY(visible) + normalized * travel)
        : round(NSMinY(visible) + travel * 0.5);
    CGFloat minHandleY = NSMinY(visible);
    CGFloat maxHandleY = MAX(minHandleY, NSMaxY(visible) - handleHeight);
    handleY = MIN(MAX(handleY, minHandleY), maxHandleY);
    CGFloat handleX = onLeft ? NSMinX(visible) : NSMaxX(visible) - handleWidth;
    NSRect handleFrame = NSMakeRect(round(handleX), round(handleY), handleWidth, handleHeight);
    if (force || !NSEqualRects(self.handlePanel.frame, handleFrame)) {
        [self.handlePanel setFrame:handleFrame display:YES];
    }

    if (self.quickChat) {
        if (![NSScreen.screens containsObject:self.quickScreen]) self.quickScreen = screen;
        NSRect area = self.quickScreen.visibleFrame;
        CGFloat width = round(area.size.width * 0.75);
        CGFloat height = MIN(area.size.height, MAX(280.0, round(area.size.height * 0.40)));
        NSRect frame = NSMakeRect(round(NSMidX(area) - width / 2), NSMaxY(area) - height, width, height);
        if (force || !NSEqualRects(self.chatPanel.frame, frame)) {
            [self.quickAnimation invalidate];
            self.quickAnimation = nil;
            if (self.chatVisible) self.chatPanel.alphaValue = 0.96;
            [self.chatPanel setFrame:frame display:YES];
        }
        return;
    }
    const CGFloat targetWidth = 420.0;
    const CGFloat targetHeight = 620.0;
    CGFloat width = MIN(targetWidth, MAX(300.0, visible.size.width - 72.0));
    if (width > visible.size.width - 8.0) width = MAX(240.0, visible.size.width - 8.0);
    CGFloat height = MIN(targetHeight, MAX(300.0, visible.size.height - 28.0));
    if (height > visible.size.height - 8.0) height = MAX(200.0, visible.size.height - 8.0);
    // The chat opens inward from the active edge and clamps inside the visible frame.
    CGFloat x = onLeft
        ? NSMinX(visible) + handleWidth + 4.0
        : NSMaxX(visible) - handleWidth - 4.0 - width;
    CGFloat minX = NSMinX(visible) + 8.0;
    CGFloat maxX = NSMaxX(visible) - 8.0 - width;
    if (maxX < minX) {
        x = NSMinX(visible) + MAX(0.0, (visible.size.width - width) * 0.5);
    } else {
        x = MIN(MAX(x, minX), maxX);
    }
    CGFloat handleCenterY = handleY + handleHeight * 0.5;
    CGFloat y = round(handleCenterY - height * 0.5);
    CGFloat minChatY = NSMinY(visible) + 6.0;
    CGFloat maxChatY = NSMaxY(visible) - 6.0 - height;
    if (maxChatY < minChatY) {
        y = NSMinY(visible) + MAX(0.0, (visible.size.height - height) * 0.5);
    } else {
        y = MIN(MAX(y, minChatY), maxChatY);
    }
    NSRect chatFrame = NSMakeRect(round(x), round(y), width, height);
    if (force || !NSEqualRects(self.chatPanel.frame, chatFrame)) {
        [self.chatPanel setFrame:chatFrame display:YES];
    }
}

- (void)layoutAllPanelsForce:(BOOL)force {
    if (!self.built) return;
    [self layoutDockPanelsForce:force];

    [self layoutChatContent];
    [self layoutNotchPanel];
    [self refreshNotch];

    if (self.snapshot.dock) {
        [self.handlePanel orderFrontRegardless];
    } else if (self.handlePanel.isVisible) {
        [self.handlePanel orderOut:nil];
    }
    if (self.chatVisible) {
        [self presentChatOnHandleSpace];
    }
}

- (void)layoutChatContent {
    if (!self.chatRoot || !self.built || self.layingOutChat) return;
    self.layingOutChat = YES;
    NSRect bounds = self.chatRoot.bounds;
    CGFloat width = bounds.size.width;
    CGFloat height = bounds.size.height;
    if (width > 4.0 && height > 4.0) {
        const CGFloat headerHeight = 62.0;
        const CGFloat bottomPad = 14.0;
        const CGFloat composerX = 14.0;
        const CGFloat sendSize = 32.0;
        const CGFloat sendInset = 8.0;
        const CGFloat statusHeight = 16.0;
        const CGFloat statusGap = 6.0;
        const CGFloat scrollGap = 10.0;
        CGFloat composerHeight = MIN(kWingComposerMaxTotalHeight, MAX(kWingComposerMinHeight, self.composerHeight));
        if (self.quickChat) composerHeight = MIN(composerHeight, height - headerHeight - bottomPad - statusHeight - 2 * statusGap - 40);
        CGFloat headerLineY = height - headerHeight;
        CGFloat composerY = bottomPad;
        CGFloat composerTop = composerY + composerHeight;
        BOOL statusVisible = self.statusRowVisible && self.statusLabel.stringValue.length > 0;
        CGFloat statusY = composerTop + statusGap;
        CGFloat scrollBottom = statusVisible ? (statusY + statusHeight + 6.0) : (composerTop + scrollGap);
        CGFloat scrollTop = headerLineY;
        CGFloat scrollHeight = MAX(40.0, scrollTop - scrollBottom);

        self.chatRoot.headerLineY = headerLineY;
        self.chatRoot.footerLineY = -1.0;

        // Header layout: tidy brand mark, title, Chats pill, then four quiet glass keys.
        CGFloat headerCenterY = height - headerHeight * 0.5;
        self.logoView.frame = NSMakeRect(14.0, round(headerCenterY - 13.0), 26.0, 26.0);
        CGFloat buttonSize = 28.0;
        CGFloat buttonGap = 2.0;
        CGFloat buttonY = round(headerCenterY - buttonSize * 0.5);
        CGFloat closeX = width - 10.0 - buttonSize;
        CGFloat openX = closeX - (buttonSize + buttonGap);
        CGFloat pinX = openX - (buttonSize + buttonGap);
        CGFloat newX = pinX - (buttonSize + buttonGap);
        self.closeButton.frame = NSMakeRect(closeX, buttonY, buttonSize, buttonSize);
        self.openButton.frame = NSMakeRect(openX, buttonY, buttonSize, buttonSize);
        self.pinButton.frame = NSMakeRect(pinX, buttonY, buttonSize, buttonSize);
        self.composeButton.frame = NSMakeRect(newX, buttonY, buttonSize, buttonSize);

        CGFloat chatsWidth = ceil([self.chatsButton desiredWidth]);
        CGFloat chatsX = newX - 6.0 - chatsWidth;
        self.chatsButton.frame = NSMakeRect(chatsX, round(headerCenterY - 14.0), chatsWidth, 28.0);

        CGFloat titleX = NSMaxX(self.logoView.frame) + 8.0;
        CGFloat titleWidth = MAX(0.0, chatsX - 6.0 - titleX);
        self.modelPicker.hidden = self.providerPicker.hidden = !self.quickChat;
        if (self.quickChat) {
            CGFloat controls = MIN(438, MAX(0, titleWidth - (titleWidth > 400 ? 135 : 0)));
            CGFloat left = chatsX - controls - 6;
            CGFloat providerWidth = MIN(152, floor(controls * 0.4));
            self.providerPicker.frame = NSMakeRect(left, round(headerCenterY - 12), providerWidth, 24);
            self.modelPicker.frame = NSMakeRect(left + providerWidth + 6, round(headerCenterY - 12),
                                               MAX(0, controls - providerWidth - 6), 24);
            titleWidth = MAX(0, left - titleX - 10);
        }
        self.titleLabel.hidden = titleWidth < 24.0;
        self.subtitleLabel.hidden = titleWidth < 24.0;
        self.titleLabel.frame = NSMakeRect(titleX, round(headerCenterY + 0.5), MAX(1.0, titleWidth), 18.0);
        self.subtitleLabel.frame = NSMakeRect(titleX, round(headerCenterY - 15.0), MAX(1.0, titleWidth), 15.0);

        // Transcript.
        self.scrollGuard++;
        self.scrollView.frame = NSMakeRect(0.0, scrollBottom, width, scrollHeight);
        [self.scrollView.verticalScroller setNeedsDisplay:YES];
        self.lastClipOriginY = self.scrollView.contentView.bounds.origin.y;
        self.scrollGuard = MAX(0, self.scrollGuard - 1);
        CGFloat jumpWidth = [self.jumpButton desiredWidth];
        self.jumpButton.frame = NSMakeRect(round(NSMaxX(self.scrollView.frame) - 12.0 - jumpWidth),
                                           round(NSMinY(self.scrollView.frame) + 12.0),
                                           jumpWidth, 28.0);

        // Single rounded composer with an integrated circular send button.
        self.composerBox.frame = NSMakeRect(composerX, composerY, MAX(60.0, width - 2.0 * composerX), composerHeight);
        CGFloat sendX = width - composerX - sendInset - sendSize;
        self.sendButton.frame = NSMakeRect(sendX, composerY + sendInset, sendSize, sendSize);

        if (statusVisible) {
            self.statusLabel.frame = NSMakeRect(18.0, round(statusY), MAX(40.0, width - 36.0), statusHeight);
        } else {
            self.statusLabel.frame = NSZeroRect;
        }

        if (self.switcherView) {
            self.switcherView.frame = NSMakeRect(0.0, 0.0, width, MAX(0.0, headerLineY));
            [self.switcherView layoutContents];
        }
        [self applyChatModeVisibility];
        [self.chatRoot setNeedsDisplay:YES];
    }
    self.layingOutChat = NO;
}

- (void)layoutNotchPanel {
    self.notchAvailable = NO;
    if (!self.notchPanel) return;
    if (@available(macOS 12.0, *)) {
        NSScreen *notchScreen = nil;
        for (NSScreen *screen in [NSScreen screens]) {
            NSEdgeInsets insets = screen.safeAreaInsets;
            if (insets.top > 0.5 &&
                screen.auxiliaryTopLeftArea.size.width > 1.0 &&
                screen.auxiliaryTopRightArea.size.width > 1.0) {
                notchScreen = screen;
                break;
            }
        }
        if (!notchScreen) return;

        NSRect screenFrame = notchScreen.frame;
        NSEdgeInsets insets = notchScreen.safeAreaInsets;
        NSRect leftArea = notchScreen.auxiliaryTopLeftArea;
        NSRect rightArea = notchScreen.auxiliaryTopRightArea;
        CGFloat menuHeight = insets.top;
        CGFloat screenTop = NSMaxY(screenFrame);
        CGFloat notchLeft = NSMaxX(leftArea);
        CGFloat notchRight = NSMinX(rightArea);
        if (notchRight <= notchLeft + 20.0) {
            CGFloat estimatedWidth = MIN(220.0, screenFrame.size.width * 0.16);
            notchLeft = NSMidX(screenFrame) - estimatedWidth * 0.5;
            notchRight = notchLeft + estimatedWidth;
        }
        CGFloat notchWidth = notchRight - notchLeft;
        CGFloat flankWidth = 70.0;
        CGFloat availableHalf = MAX(0.0, (screenFrame.size.width - notchWidth) * 0.5 - 8.0);
        flankWidth = MIN(flankWidth, MAX(46.0, availableHalf));
        CGFloat totalWidth = notchWidth + flankWidth * 2.0;
        CGFloat originX = round(NSMidX(screenFrame) - totalWidth * 0.5);
        CGFloat minX = NSMinX(screenFrame) + 6.0;
        CGFloat maxX = NSMaxX(screenFrame) - totalWidth - 6.0;
        if (minX <= maxX) originX = MIN(MAX(originX, minX), maxX);
        CGFloat capsuleHeight = menuHeight + 4.0;
        NSRect panelFrame = NSMakeRect(originX, screenTop - capsuleHeight, totalWidth, capsuleHeight);

        self.notchAvailable = YES;
        self.notchView.menuHeight = menuHeight;
        self.notchView.leftFlankWidth = MAX(20.0, notchLeft - originX);
        self.notchView.rightFlankWidth = MAX(20.0, originX + totalWidth - notchRight);
        if (!NSEqualRects(self.notchPanel.frame, panelFrame)) {
            [self.notchPanel setFrame:panelFrame display:YES];
        }
        [self.notchView setNeedsDisplay:YES];
    }
}

- (void)screenParametersChanged:(NSNotification *)notification {
    (void)notification;
    if (![NSThread isMainThread]) {
        __weak typeof(self) weakSelf = self;
        dispatch_async(dispatch_get_main_queue(), ^{
            WingPanelController *strongSelf = weakSelf;
            [strongSelf handleScreenParametersChanged];
        });
        return;
    }
    [self handleScreenParametersChanged];
}

- (void)handleScreenParametersChanged {
    if (!self.started) return;
    [self layoutAllPanelsForce:YES];
    [self refreshNotch];
}

#pragma mark Accent and header

- (void)applyPanelPalette:(NSDictionary<NSString *, NSString *> *)palette {
    WingSchemeID = palette[@"id"];
    NSMutableDictionary *colors = [NSMutableDictionary dictionary];
    for (NSString *key in @[@"background", @"bubble", @"foreground", @"strong", @"muted", @"notice"]) {
        if (palette[key]) colors[key] = WingAccentFromHex(palette[key]);
    }
    WingPalette = [colors copy];
    BOOL light = [palette[@"mode"] isEqualToString:@"light"];
    self.chatPanel.appearance = [NSAppearance appearanceNamed:light ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua];
    self.titleLabel.textColor = WingStrongTextColor();
    self.composerBox.placeholderLabel.textColor = WingMutedTextColor();
    self.composerBox.textView.textColor = WingStrongTextColor();
    for (WingIconButton *button in @[self.composeButton, self.closeButton, self.openButton]) {
        button.tintColor = WingBodyTextColor();
    }
    NSMutableAttributedString *empty = [self.transcriptView.emptyLabel.attributedStringValue mutableCopy];
    [empty addAttribute:NSForegroundColorAttributeName value:WingBodyTextColor() range:NSMakeRange(0, empty.length)];
    self.transcriptView.emptyLabel.attributedStringValue = empty;
    for (WingBubbleView *bubble in self.transcriptView.bubbles) {
        [bubble configureWithRole:bubble.role text:bubble.text provider:bubble.provider accent:self.accentColor];
        if (@available(macOS 12.0, *)) bubble.reply.underPageBackgroundColor = WingCanvasColor();
    }
    [self.chatRoot setNeedsDisplay:YES];
    [self.composerBox setNeedsDisplay:YES];
}

- (void)applyAccentColor:(NSColor *)color {
    if (!color) color = WingAccentFromHex(@"#4285f4");
    self.accentColor = color;
    self.chatRoot.accentColor = color;
    self.handleView.accentColor = color;
    self.notchView.accentColor = color;
    self.composerBox.accentColor = color;
    self.sendButton.accentColor = color;
    self.sendButton.inkColor = WingInkForAccent(color);
    self.chatsButton.accentColor = color;
    self.jumpButton.accentColor = color;
    self.transcriptView.accentColor = color;
    self.switcherView.accentColor = color;
    [self refreshPinButton];
    [self refreshHeaderUI];
    [self refreshStatusUI];
    [self updateHandleAppearance];
    [self.notchView setNeedsDisplay:YES];
}

- (void)updateHandleAppearance {
    BOOL working = self.stopRequested || self.snapshot.busy || self.snapshot.running > 0;
    BOOL complete = !working && self.completionTransient;
    BOOL active = self.chatVisible || self.pinned;
    if (working) {
        self.handleView.mode = WingHandleModeWorking;
    } else if (complete) {
        self.handleView.mode = WingHandleModeComplete;
    } else if (active) {
        self.handleView.mode = WingHandleModeActive;
    } else {
        self.handleView.mode = WingHandleModeIdle;
    }
    self.handleView.accentColor = self.accentColor;
    self.handleView.spinnerAngle = self.spinnerAngle;
    [self.handleView setNeedsDisplay:YES];
}

- (void)refreshPinButton {
    if (!self.pinButton) return;
    if (!self.pinButtonHasAppearance || self.pinButtonShownPinned != self.pinned) {
        self.pinButtonHasAppearance = YES;
        self.pinButtonShownPinned = self.pinned;
        NSString *symbol = self.pinned ? @"pin.fill" : @"pin";
        NSString *fallback = self.pinned ? @"◆" : @"◇";
        [self.pinButton setSymbolNamed:symbol fallback:fallback];
        NSString *label = self.pinned ? @"Unpin panel" : @"Pin panel";
        self.pinButton.toolTip = label;
        [self.pinButton setAccessibilityLabel:label];
    }
    NSColor *tint = self.pinned
        ? WingBlend(self.accentColor, WingWhite(1.0, 1.0), 0.26)
        : WingBodyTextColor();
    [self.pinButton setTintColor:tint];
}

- (void)refreshQuakePickers {
    NSDictionary *choices = self.snapshot.pickers;
    BOOL existing = self.snapshot.active.length > 0;
    for (NSPopUpButton *picker in @[self.providerPicker, self.modelPicker]) {
        BOOL model = picker == self.modelPicker;
        NSString *selected = model ? choices[@"model"] : self.snapshot.provider;
        [picker removeAllItems];
        if (model) {
            [picker addItemWithTitle:@"CLI default"];
            picker.lastItem.representedObject = @"";
        }
        for (NSDictionary *choice in choices[model ? @"models" : @"providers"]) {
            NSString *name = choice[@"name"];
            if (!model && existing && ![choice[@"id"] isEqualToString:selected]) {
                name = [@"New chat with " stringByAppendingString:name];
            }
            NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:name action:nil keyEquivalent:@""];
            item.representedObject = choice[@"id"];
            item.toolTip = choice[@"id"];
            [picker.menu addItem:item];
        }
        NSInteger index = [picker indexOfItemWithRepresentedObject:selected ?: @""];
        if (index < 0) {
            [picker insertItemWithTitle:selected.length ? selected : @"Not connected" atIndex:0];
            [picker itemAtIndex:0].enabled = NO;
            index = 0;
        }
        [picker selectItemAtIndex:index];
        picker.toolTip = picker.title;
    }
}

- (void)quakePickerChanged:(NSPopUpButton *)picker {
    NSString *value = picker.selectedItem.representedObject;
    if (!value || self.snapshot.busy || self.pendingSend) return;
    [self emitAction:@{ @"type": picker == self.modelPicker ? @"model" : @"provider",
                        @"active": self.snapshot.active ?: @"", @"provider": self.snapshot.provider ?: @"",
                        @"id": value }];
    [self focusChatPanel];
}

- (void)refreshHeaderUI {
    BOOL available = !self.snapshot.busy && !self.pendingSend;
    self.providerPicker.enabled = available && self.providerPicker.numberOfItems > 1;
    self.modelPicker.enabled = available && self.modelPicker.numberOfItems > 1;
    NSString *title = self.snapshot.title.length > 0
        ? self.snapshot.title
        : (self.snapshot.active.length == 0 ? @"New chat" : @"Wing");
    self.titleLabel.stringValue = title;
    self.titleLabel.toolTip = title;

    NSString *provider = WingProviderName(self.snapshot.provider);
    NSMutableArray<NSString *> *parts = [NSMutableArray arrayWithObject:provider];
    if (self.stopRequested) {
        [parts addObject:@"Stopping…"];
    } else if (self.snapshot.busy) {
        [parts addObject:@"Working…"];
    } else if (self.snapshot.running > 0) {
        [parts addObject:(self.snapshot.running == 1
                         ? @"1 running"
                         : [NSString stringWithFormat:@"%ld running", (long)self.snapshot.running])];
    } else if (self.snapshot.blocked.length > 0) {
        [parts addObject:@"Unavailable"];
    }
    NSString *status = [parts componentsJoinedByString:@" · "];

    NSColor *dotColor;
    if (self.stopRequested || self.snapshot.busy || self.snapshot.running > 0) {
        dotColor = self.accentColor;
    } else if (self.snapshot.blocked.length > 0) {
        dotColor = WingWarningColor();
    } else {
        dotColor = WingWhite(1.0, 0.34);
    }
    NSMutableParagraphStyle *paragraph = [[NSMutableParagraphStyle alloc] init];
    paragraph.lineBreakMode = NSLineBreakByTruncatingTail;
    NSMutableAttributedString *subtitle = [[NSMutableAttributedString alloc] initWithString:@"● " attributes:@{
        NSFontAttributeName: [NSFont systemFontOfSize:8.5 weight:NSFontWeightSemibold],
        NSForegroundColorAttributeName: dotColor,
        NSParagraphStyleAttributeName: paragraph
    }];
    [subtitle appendAttributedString:[[NSAttributedString alloc] initWithString:status attributes:@{
        NSFontAttributeName: [NSFont systemFontOfSize:11.5 weight:NSFontWeightRegular],
        NSForegroundColorAttributeName: WingMutedTextColor(),
        NSParagraphStyleAttributeName: paragraph
    }]];
    self.subtitleLabel.attributedStringValue = subtitle;
    self.subtitleLabel.toolTip = status;
}

- (NSString *)imageProviderError {
    return WingImageProviderError(self.snapshot.provider);
}

- (void)refreshComposerUI {
    NSString *placeholder = self.snapshot.blocked.length > 0 ? @"Draft a message…" : @"Message Wing…";
    self.composerBox.placeholderText = placeholder;
    if (![self.composerBox.accentColor isEqual:self.accentColor]) {
        self.composerBox.accentColor = self.accentColor;
    }
    [self refreshSendButton];
    [self refreshStatusUI];
}

- (BOOL)canSendNow {
    if (self.pendingSend) return NO;
    if (self.snapshot.busy) return NO;
    if (self.snapshot.blocked.length > 0) return NO;
    NSArray<WingDraftImage *> *images = [self currentDraftImages];
    if (images.count > 0) {
        if ([self imageProviderError].length > 0) return NO;
        if (images.count > kWingMaxDraftImages) return NO;
        NSUInteger total = 0;
        for (WingDraftImage *image in images) {
            if (image.byteLength == 0 || image.byteLength > kWingMaxImageBytes) return NO;
            total += image.byteLength;
        }
        if (total > kWingMaxTotalImageBytes) return NO;
    }
    NSString *text = self.composerBox.textView.string ?: @"";
    NSString *trimmed = [text stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    return trimmed.length > 0 || images.count > 0;
}

- (void)refreshSendButton {
    if (self.snapshot.busy) {
        self.sendButton.style = WingActionButtonStyleStop;
        self.sendButton.enabled = !self.stopRequested;
        self.sendButton.toolTip = self.stopRequested ? @"Stopping…" : @"Stop response";
        [self.sendButton setAccessibilityLabel:@"Stop response"];
    } else {
        self.sendButton.style = WingActionButtonStyleSend;
        self.sendButton.enabled = [self canSendNow];
        NSString *tooltip = self.snapshot.blocked.length > 0 ? self.snapshot.blocked : @"Send message";
        if (self.snapshot.blocked.length == 0 && [self currentDraftImages].count > 0) {
            NSString *providerError = [self imageProviderError];
            if (providerError.length > 0) tooltip = providerError;
        }
        self.sendButton.toolTip = tooltip;
        [self.sendButton setAccessibilityLabel:@"Send message"];
    }
    self.sendButton.inkColor = WingInkForAccent(self.accentColor);
    [self.sendButton setNeedsDisplay:YES];
}

- (void)refreshStatusUI {
    NSString *text = @"";
    NSColor *color = WingMutedTextColor();
    if (self.localError.length > 0) {
        text = self.localError;
        color = WingNoticeTextColor();
    } else if ([self currentDraftImages].count > 0 && [self imageProviderError].length > 0) {
        text = [self imageProviderError];
        color = WingNoticeTextColor();
    } else if (self.snapshot.blocked.length > 0) {
        text = self.snapshot.blocked;
        color = WingNoticeTextColor();
    } else if (self.pendingSend) {
        text = @"Sending…";
        color = WingMutedTextColor();
    } else if (self.stopRequested) {
        text = @"Stopping…";
        color = WingMutedTextColor();
    } else if (self.snapshot.busy) {
        text = @"Responding…";
        color = WingBlend(self.accentColor, WingStrongTextColor(), 0.48);
    }
    BOOL visible = text.length > 0;
    self.statusLabel.stringValue = text;
    self.statusLabel.textColor = color;
    self.statusLabel.toolTip = visible ? text : nil;
    self.statusLabel.hidden = self.chatsSwitcherVisible || !visible;
    BOOL changed = (self.statusRowVisible != visible);
    self.statusRowVisible = visible;
    if (changed && self.built && !self.buildingChat) {
        [self layoutChatContent];
        if (self.chatVisible) [self refreshTranscriptForceStick:NO];
    }
}

#pragma mark Chat switcher

- (void)applyChatModeVisibility {
    if (!self.switcherView) return;
    BOOL switcher = self.chatsSwitcherVisible;
    self.switcherView.hidden = !switcher;
    self.scrollView.hidden = switcher;
    self.composerBox.hidden = switcher;
    self.sendButton.hidden = switcher;
    self.statusLabel.hidden = switcher || !self.statusRowVisible;
    [self updateJumpButton];
}

- (void)toggleChatsSwitcher {
    if (!self.chatPanel.isVisible) return;
    [self setChatsSwitcherVisible:!self.chatsSwitcherVisible focusComposer:YES];
}

- (void)chatsPressed:(id)sender {
    (void)sender;
    [self toggleChatsSwitcher];
}

- (void)handleCancelRequest {
    if (self.chatsSwitcherVisible) {
        [self setChatsSwitcherVisible:NO focusComposer:YES];
    } else {
        [self closeChatPanel];
    }
}

- (void)setChatsSwitcherVisible:(BOOL)visible focusComposer:(BOOL)focusComposer {
    if (!self.switcherView || !self.chatPanel) return;
    if (visible) {
        if (!self.chatVisible) return;
        [self cancelCollapseTimer];
        [self cancelHoverTimer];
        self.chatsSwitcherVisible = YES;
        [self.chatsButton setActive:YES];
        self.chatsButton.toolTip = @"Back to chat (⌘K)";
        [self.chatsButton setAccessibilityHelp:@"Close the chat switcher"];
        [self.switcherView presentWithChats:self.snapshot.chats active:self.snapshot.active accent:self.accentColor];
        [self layoutChatContent];
        [self applyChatModeVisibility];
        [self presentChatOnHandleSpace];
        [self.chatPanel makeKeyWindow];
        [self.switcherView focusSearch];
        [self updateHandleAppearance];
        return;
    }
    if (!self.chatsSwitcherVisible) return;
    self.chatsSwitcherVisible = NO;
    [self.switcherView dismiss];
    [self.chatsButton setActive:NO];
    self.chatsButton.toolTip = @"Chats (⌘K)";
    [self.chatsButton setAccessibilityHelp:@"Open the chat switcher"];
    [self applyChatModeVisibility];
    if (focusComposer && self.chatVisible) {
        [self focusChatPanel];
    } else if (!self.chatVisible) {
        [self.composerBox setFocused:NO];
    }
    if (self.chatVisible) {
        [self updateJumpButton];
        [self scheduleCollapseIfNeeded];
    }
    [self updateHandleAppearance];
}

- (void)switchToChatFromSwitcher:(NSString *)chatID {
    if (![chatID isKindOfClass:[NSString class]] || chatID.length == 0) return;
    [self saveCurrentDraft];
    [self setChatsSwitcherVisible:NO focusComposer:YES];
    [self emitAction:@{ @"type": @"switch", @"id": chatID }];
}

#pragma mark Drafts

- (void)saveCurrentDraft {
    if (!self.drafts) return;
    NSString *key = self.draftKey ?: @"";
    NSString *text = self.composerBox.textView.string ?: @"";
    if (text.length > 0) {
        self.drafts[key] = [text copy];
    } else {
        [self.drafts removeObjectForKey:key];
    }
    NSArray<WingDraftImage *> *images = self.draftImages[key];
    if (images.count == 0) [self.draftImages removeObjectForKey:key];
}

- (void)activateDraftForChat:(NSString *)chatId {
    NSString *key = chatId.length > 0 ? [chatId copy] : @"";
    if ([key isEqualToString:(self.draftKey ?: @"")]) return;
    [self saveCurrentDraft];
    self.draftKey = key;
    NSString *draft = self.drafts[key] ?: @"";
    NSArray<WingDraftImage *> *images = self.draftImages[key] ?: @[];
    [self.composerBox setDraftImages:images];
    [self setComposerText:draft];
}

- (NSArray<WingDraftImage *> *)currentDraftImages {
    NSArray<WingDraftImage *> *images = self.draftImages[self.draftKey ?: @""];
    return images ?: @[];
}

- (NSMutableArray<WingDraftImage *> *)mutableDraftImagesForCurrentChat {
    NSString *key = self.draftKey ?: @"";
    NSMutableArray<WingDraftImage *> *images = self.draftImages[key];
    if (!images) {
        images = [NSMutableArray array];
        self.draftImages[key] = images;
    }
    return images;
}

- (void)syncComposerImagesAndLayout {
    NSArray<WingDraftImage *> *images = [self currentDraftImages];
    [self.composerBox setDraftImages:images];
    CGFloat preferred = [self.composerBox preferredHeight];
    BOOL resized = fabs(preferred - self.composerHeight) > 0.25;
    self.composerHeight = preferred;
    [self.composerBox refreshLayout];
    if (self.built && !self.buildingChat) {
        [self layoutChatContent];
        if (resized) [self refreshTranscriptForceStick:NO];
    }
    [self refreshComposerUI];
}

- (void)removeDraftImageAtIndex:(NSUInteger)index {
    NSString *key = self.draftKey ?: @"";
    NSMutableArray<WingDraftImage *> *images = self.draftImages[key];
    if (!images || index >= images.count) return;
    [images removeObjectAtIndex:index];
    if (images.count == 0) [self.draftImages removeObjectForKey:key];
    if (self.localError.length > 0) self.localError = @"";
    [self syncComposerImagesAndLayout];
    if (self.chatVisible) {
        [self.chatPanel makeFirstResponder:self.composerBox.textView];
        [self.composerBox setFocused:YES];
    }
}

- (BOOL)pasteImageFromPasteboard {
    if (self.chatsSwitcherVisible) return NO;
    NSPasteboard *pasteboard = [NSPasteboard generalPasteboard];
    if (!WingPasteboardHasImage(pasteboard)) return NO;
    NSString *providerError = [self imageProviderError];
    if (providerError.length > 0) {
        self.localError = providerError;
        [self refreshComposerUI];
        return YES;
    }
    NSArray<WingDraftImage *> *current = [self currentDraftImages];
    if (current.count >= kWingMaxDraftImages) {
        self.localError = @"Attach at most 4 images per message.";
        [self refreshComposerUI];
        return YES;
    }
    self.imageCounter += 1;
    NSString *prefix = [NSString stringWithFormat:@"pasted-image-%lu", (unsigned long)self.imageCounter];
    NSString *error = nil;
    WingDraftImage *image = WingReadClipboardImage(pasteboard, prefix, &error);
    if (!image) {
        self.localError = error.length > 0 ? error : @"That image couldn't be read.";
        [self refreshComposerUI];
        return YES;
    }
    if (image.byteLength == 0 || image.byteLength > kWingMaxImageBytes) {
        self.localError = @"Use PNG or JPEG images up to 5 MiB each.";
        [self refreshComposerUI];
        return YES;
    }
    NSUInteger total = 0;
    for (WingDraftImage *item in current) total += item.byteLength;
    if (total + image.byteLength > kWingMaxTotalImageBytes) {
        self.localError = @"Attachments must total at most 32 MiB per message.";
        [self refreshComposerUI];
        return YES;
    }
    NSMutableArray<WingDraftImage *> *images = [self mutableDraftImagesForCurrentChat];
    [images addObject:image];
    self.localError = @"";
    [self syncComposerImagesAndLayout];
    if (self.chatVisible) {
        [self.chatPanel makeFirstResponder:self.composerBox.textView];
        [self.composerBox setFocused:YES];
    }
    return YES;
}

#pragma mark Transcript and scrolling

- (NSArray<WingChatMessage *> *)displayMessages {
    NSMutableArray<WingChatMessage *> *list = [NSMutableArray array];
    for (WingChatMessage *message in self.snapshot.messages) {
        if (message.text.length > 0) [list addObject:message];
    }
    WingPendingSend *pending = self.pendingSend;
    if (pending && pending.text.length > 0) {
        BOOL alreadyPresent = NO;
        WingChatMessage *last = list.lastObject;
        if (last && [last.role isEqualToString:@"user"] && [last.text isEqualToString:pending.text]) {
            alreadyPresent = YES;
        }
        if (!alreadyPresent) {
            [list addObject:[WingChatMessage messageWithRole:@"user" text:pending.text]];
        }
    }
    return [list copy];
}

- (void)refreshTranscriptForceStick:(BOOL)forceStick {
    if (!self.transcriptView || !self.scrollView) return;
    if (forceStick) self.stickToBottom = YES;
    CGFloat width = self.scrollView.contentSize.width;
    CGFloat minHeight = self.scrollView.contentSize.height;
    if (width <= 0.0) width = self.scrollView.frame.size.width;
    if (minHeight <= 0.0) minHeight = self.scrollView.frame.size.height;
    [self.transcriptView updateWithMessages:[self displayMessages]
                                      width:width
                                  minHeight:minHeight
                                   provider:self.snapshot.provider
                                     accent:self.accentColor];
    if (self.stickToBottom) {
        [self scrollTranscriptToBottomAnimated:NO];
    } else {
        [self updateJumpButton];
    }
    [self.scrollView.verticalScroller setNeedsDisplay:YES];
}

- (void)scrollTranscriptToBottomAnimated:(BOOL)animated {
    if (!self.scrollView || !self.transcriptView) return;
    NSClipView *clip = self.scrollView.contentView;
    if (!clip) return;
    CGFloat contentHeight = self.transcriptView.frame.size.height;
    CGFloat visibleHeight = clip.bounds.size.height;
    CGFloat targetY = MAX(0.0, contentHeight - visibleHeight);
    NSPoint target = NSMakePoint(0.0, targetY);
    self.stickToBottom = YES;

    if (!animated) {
        self.scrollGuard++;
        [clip setBoundsOrigin:target];
        [self.scrollView reflectScrolledClipView:clip];
        self.lastClipOriginY = clip.bounds.origin.y;
        self.scrollGuard = MAX(0, self.scrollGuard - 1);
        [self updateJumpButton];
        return;
    }

    self.scrollGuard++;
    __weak typeof(self) weakSelf = self;
    [NSAnimationContext runAnimationGroup:^(NSAnimationContext *context) {
        context.duration = 0.16;
        context.allowsImplicitAnimation = YES;
        [[clip animator] setBoundsOrigin:target];
        [self.scrollView reflectScrolledClipView:clip];
    } completionHandler:^{
        WingPanelController *strongSelf = weakSelf;
        if (!strongSelf) return;
        strongSelf.scrollGuard = MAX(0, strongSelf.scrollGuard - 1);
        strongSelf.lastClipOriginY = clip.bounds.origin.y;
        [strongSelf updateJumpButton];
    }];
    [self updateJumpButton];
}

- (void)clipViewBoundsDidChange:(NSNotification *)notification {
    (void)notification;
    if (self.scrollGuard > 0 || !self.chatVisible) return;
    NSClipView *clip = self.scrollView.contentView;
    CGFloat originY = clip.bounds.origin.y;
    // Only origin changes are user scrolling; viewport-height changes come from layout.
    if (fabs(originY - self.lastClipOriginY) < 0.25) return;
    self.lastClipOriginY = originY;
    CGFloat visibleHeight = clip.bounds.size.height;
    CGFloat contentHeight = self.transcriptView.frame.size.height;
    CGFloat distance = contentHeight - (originY + visibleHeight);
    self.stickToBottom = (distance <= 30.0) || (contentHeight <= visibleHeight + 1.0);
    [self updateJumpButton];
}

- (void)updateJumpButton {
    if (!self.jumpButton || !self.scrollView || !self.transcriptView) return;
    CGFloat contentHeight = self.transcriptView.frame.size.height;
    CGFloat visibleHeight = self.scrollView.contentSize.height;
    BOOL show = self.chatVisible && !self.chatsSwitcherVisible && !self.stickToBottom &&
                contentHeight > visibleHeight + 1.0 && self.scrollView.frame.size.height > 70.0;
    self.jumpButton.hidden = !show;
}

#pragma mark Handle drag

- (void)handleDragBegan {
    if (!self.snapshot.dock) return;
    self.handleDragging = YES;
    self.handleDragStartY = self.handlePanel.frame.origin.y;
    [self cancelHoverTimer];
    [self cancelCollapseTimer];
}

- (void)handleDragMoved:(CGFloat)deltaY {
    if (!self.handleDragging) return;
    NSScreen *screen = [self dockScreen];
    if (!screen) return;
    NSRect visible = screen.visibleFrame;
    const CGFloat handleHeight = 68.0;
    CGFloat minY = NSMinY(visible);
    CGFloat maxY = MAX(minY, NSMaxY(visible) - handleHeight);
    CGFloat targetY = MIN(MAX(self.handleDragStartY + deltaY, minY), maxY);
    CGFloat travel = maxY - minY;
    self.dockHandlePosition = travel > 0.0
        ? MIN(MAX((targetY - minY) / travel, 0.0), 1.0)
        : 0.5;
    [self layoutDockPanelsForce:NO];
}

- (void)handleDragEnded {
    if (!self.handleDragging) return;
    self.handleDragging = NO;
    [[NSUserDefaults standardUserDefaults] setDouble:(double)self.dockHandlePosition
                                              forKey:kWingDockHandlePositionKey];
    // A drop is not a fresh hover. Wait for the next entry or click to open.
    [self scheduleCollapseIfNeeded];
}

#pragma mark Hover, pin, open, close

- (BOOL)pointerInsideHandleOrChat {
    NSPoint mouse = [NSEvent mouseLocation];
    if (self.handlePanel && self.handlePanel.isVisible && NSPointInRect(mouse, self.handlePanel.frame)) return YES;
    if (self.chatPanel && self.chatPanel.isVisible && NSPointInRect(mouse, self.chatPanel.frame)) return YES;
    return NO;
}

- (void)scheduleCollapseTimerWithDelay:(NSTimeInterval)delay force:(BOOL)force {
    [self.collapseTimer invalidate];
    self.collapseForce = force;
    self.collapseTimer = [self scheduleTimerWithInterval:delay selector:@selector(collapseTimerFired) repeats:NO];
}

- (void)scheduleCollapseIfNeeded {
    if (!self.chatVisible || self.pinned || self.chatsSwitcherVisible) return;
    if (self.chatPanel.isKeyWindow) return;
    if ([self pointerInsideHandleOrChat]) return;
    [self scheduleCollapseTimerWithDelay:0.35 force:NO];
}

- (void)collapseTimerFired {
    self.collapseTimer = nil;
    BOOL force = self.collapseForce;
    self.collapseForce = NO;
    if (self.handleDragging) return;
    if (!self.chatVisible || self.pinned || self.chatsSwitcherVisible) return;
    if (self.chatPanel.isKeyWindow) return;
    // Focus can return to the foreground app while the user is opening the handle.
    if (NSMouseInRect(NSEvent.mouseLocation, self.handlePanel.frame, NO)) return;
    if (!force && [self pointerInsideHandleOrChat]) return;
    [self closeChatPanel];
}

- (void)scheduleHoverOpen {
    if (self.quickChat) return;
    if (self.hoverTimer || !self.snapshot.dock || self.handleDragging) return;
    if (self.chatVisible && self.chatPanel.isVisible && self.chatPanel.isOnActiveSpace) return;
    self.hoverTimer = [self scheduleTimerWithInterval:0.12 selector:@selector(hoverTimerFired) repeats:NO];
}

- (void)hoverTimerFired {
    self.hoverTimer = nil;
    if (!self.snapshot.dock || self.handleDragging) return;
    if (self.chatVisible) {
        [self presentChatOnHandleSpace];
    } else {
        [self openChatPanelWithFocus:NO];
    }
}

// Keep the popup in the visible handle's window group. An independently
// ordered window can be "visible" on a different desktop.
- (void)presentChatOnHandleSpace {
    if (self.quickChat && self.chatVisible) {
        [self.chatPanel orderFrontRegardless];
        return;
    }
    if (!self.chatVisible || !self.snapshot.dock) return;
    if (self.chatPanel.parentWindow != self.handlePanel ||
        (self.handlePanel.isOnActiveSpace && !self.chatPanel.isOnActiveSpace)) {
        [self.chatPanel.parentWindow removeChildWindow:self.chatPanel];
        if (self.chatPanel.isVisible) [self.chatPanel orderOut:nil];
        [self.handlePanel addChildWindow:self.chatPanel ordered:NSWindowAbove];
        [self layoutDockPanelsForce:NO];
    }
    [self.chatPanel orderFrontRegardless];
}

- (void)disableQuakeChat {
    if (self.quickChat) [self closeChatPanel];
}

- (void)toggleQuickChat {
    if (!self.built || self.handleDragging) return;
    BOOL closing = self.quickChat && self.chatVisible && self.chatPanel.isOnActiveSpace;
    if (!closing) {
        if (self.chatVisible) [self closeChatPanel];
        self.quickChat = YES;
        self.quickScreen = [self dockScreen];
        for (NSScreen *screen in NSScreen.screens) {
            if (NSPointInRect(NSEvent.mouseLocation, screen.frame)) {
                self.quickScreen = screen;
                break;
            }
        }
        [self layoutDockPanelsForce:YES];
        self.chatPanel.alphaValue = 0;
        [self openChatPanelWithFocus:YES];
    }
    [self.quickAnimation invalidate];
    self.quickAnimation = nil;
    NSPanel *panel = self.chatPanel;
    if (NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion) {
        if (closing) [self closeChatPanel];
        else panel.alphaValue = 0.96;
        return;
    }
    NSPoint target = panel.frame.origin;
    NSPoint start = target;
    CGFloat initialAlpha = panel.alphaValue;
    if (closing) target.y = NSMaxY(self.quickScreen.visibleFrame);
    else start.y = NSMaxY(self.quickScreen.visibleFrame);
    [panel setFrameOrigin:start];
    NSTimeInterval began = NSProcessInfo.processInfo.systemUptime;
    __weak typeof(self) weakSelf = self;
    self.quickAnimation = [NSTimer timerWithTimeInterval:1.0 / 60 repeats:YES block:^(NSTimer *timer) {
        CGFloat t = MIN(1.0, (NSProcessInfo.processInfo.systemUptime - began) / (closing ? 0.14 : 0.19));
        CGFloat progress = closing ? t * t : 1 - pow(1 - t, 3);
        [panel setFrameOrigin:NSMakePoint(target.x, round(start.y + (target.y - start.y) * progress))];
        panel.alphaValue = initialAlpha + ((closing ? 0 : 0.96) - initialAlpha) * progress;
        if (t >= 1) {
            [timer invalidate];
            weakSelf.quickAnimation = nil;
            if (closing) [weakSelf closeChatPanel];
        }
    }];
    [[NSRunLoop mainRunLoop] addTimer:self.quickAnimation forMode:NSRunLoopCommonModes];
}

- (void)openChatPanelWithFocus:(BOOL)focus {
    if (!self.snapshot.dock && !self.quickChat) return;
    [self cancelHoverTimer];
    [self cancelCollapseTimer];
    BOOL wasVisible = self.chatVisible;
    self.chatVisible = YES;
    self.stickToBottom = YES;
    [self presentChatOnHandleSpace];
    if (focus) {
        [self.chatPanel makeKeyWindow];
        [self.chatPanel makeFirstResponder:self.composerBox.textView];
        [self.composerBox setFocused:YES];
    }
    if (!wasVisible) {
        [self layoutChatContent];
        [self refreshTranscriptForceStick:YES];
    }
    [self updateJumpButton];
    [self updateHandleAppearance];
}

- (void)focusChatPanel {
    if (!self.chatVisible) {
        [self openChatPanelWithFocus:YES];
        return;
    }
    [self cancelCollapseTimer];
    [self presentChatOnHandleSpace];
    [self.chatPanel makeKeyWindow];
    if (self.chatsSwitcherVisible) {
        [self.composerBox setFocused:NO];
        [self.switcherView focusSearch];
        return;
    }
    [self.chatPanel makeFirstResponder:self.composerBox.textView];
    [self.composerBox setFocused:YES];
}

- (void)closeChatPanel {
    [self.quickAnimation invalidate];
    self.quickAnimation = nil;
    [self cancelHoverTimer];
    [self cancelCollapseTimer];
    self.chatVisible = NO;
    [self setChatsSwitcherVisible:NO focusComposer:NO];
    self.pinned = NO;
    self.stickToBottom = YES;
    [self.composerBox setFocused:NO];
    [self.chatPanel.parentWindow removeChildWindow:self.chatPanel];
    [self.chatPanel orderOut:nil];
    if (self.quickChat) {
        self.quickChat = NO;
        self.quickScreen = nil;
        self.chatPanel.alphaValue = 1;
        [self layoutDockPanelsForce:NO];
    }
    self.jumpButton.hidden = YES;
    [self refreshPinButton];
    [self updateHandleAppearance];
    [self updateJumpButton];
}

- (void)handleViewClicked {
    if (!self.snapshot.dock) return;
    if (self.quickChat) [self closeChatPanel];
    if (!self.chatVisible) {
        [self openChatPanelWithFocus:YES];
    } else if (self.chatPanel.isKeyWindow && self.chatPanel.isOnActiveSpace &&
               (self.chatPanel.occlusionState & NSWindowOcclusionStateVisible)) {
        [self closeChatPanel];
    } else {
        [self focusChatPanel];
    }
}

- (void)handleHoverChanged:(BOOL)inside {
    if (self.handleDragging) return;
    if (inside) {
        [self cancelCollapseTimer];
        [self scheduleHoverOpen];
    } else {
        [self cancelHoverTimer];
        [self scheduleCollapseIfNeeded];
    }
}

#pragma mark Window delegate

- (void)windowDidBecomeKey:(NSNotification *)notification {
    if ((NSWindow *)notification.object == self.chatPanel) {
        [self cancelCollapseTimer];
        [self updateHandleAppearance];
    }
}

- (void)windowDidResignKey:(NSNotification *)notification {
    if ((NSWindow *)notification.object == self.chatPanel) {
        [self.composerBox setFocused:NO];
        if (self.chatsSwitcherVisible) return;
        if (self.chatVisible && !self.pinned) {
            [self scheduleCollapseTimerWithDelay:0.16 force:YES];
        }
    }
}

#pragma mark Actions

- (void)emitAction:(NSDictionary *)action {
    NSError *error = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:action options:0 error:&error];
    if (!data) return;
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (!json) return;
    wing_action(json.UTF8String);
}

- (NSString *)nextActionToken {
    self.tokenCounter += 1;
    unsigned long long millis = (unsigned long long)([NSDate timeIntervalSinceReferenceDate] * 1000.0);
    return [NSString stringWithFormat:@"wing-%llu-%lu", millis, (unsigned long)self.tokenCounter];
}

- (void)setComposerText:(NSString *)text {
    self.composerBox.textView.string = text ?: @"";
    NSInteger length = (NSInteger)self.composerBox.textView.string.length;
    if (length < 0) length = 0;
    [self.composerBox.textView setSelectedRange:NSMakeRange((NSUInteger)length, 0)];
    [self.composerBox refreshLayout];
    self.composerHeight = [self.composerBox preferredHeight];
}

- (void)sendComposerMessage {
    if (self.pendingSend) return;
    if (self.snapshot.busy || self.snapshot.blocked.length > 0) return;
    NSString *raw = self.composerBox.textView.string ?: @"";
    NSString *trimmed = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSArray<WingDraftImage *> *images = [[self currentDraftImages] copy];
    if (trimmed.length == 0 && images.count == 0) return;
    if (images.count > 0) {
        NSString *providerError = [self imageProviderError];
        if (providerError.length > 0) {
            self.localError = providerError;
            [self refreshComposerUI];
            return;
        }
        if (images.count > kWingMaxDraftImages) {
            self.localError = @"Attach at most 4 images per message.";
            [self refreshComposerUI];
            return;
        }
        NSUInteger total = 0;
        for (WingDraftImage *image in images) {
            if (image.byteLength == 0 || image.byteLength > kWingMaxImageBytes) {
                self.localError = @"Use PNG or JPEG images up to 5 MiB each.";
                [self refreshComposerUI];
                return;
            }
            total += image.byteLength;
        }
        if (total > kWingMaxTotalImageBytes) {
            self.localError = @"Attachments must total at most 32 MiB per message.";
            [self refreshComposerUI];
            return;
        }
    }

    WingPendingSend *pending = [[WingPendingSend alloc] init];
    pending.token = [self nextActionToken];
    pending.text = trimmed;
    pending.originalText = raw;
    pending.active = self.snapshot.active ?: @"";
    pending.images = images;
    pending.createdAt = [NSDate timeIntervalSinceReferenceDate];

    self.localError = @"";
    self.stopRequested = NO;
    self.pendingSend = pending;
    self.composerBox.textView.string = @"";
    NSString *draftKey = self.draftKey ?: @"";
    [self.drafts removeObjectForKey:draftKey];
    [self.draftImages removeObjectForKey:draftKey];
    [self.composerBox setDraftImages:@[]];
    self.composerHeight = kWingComposerMinHeight;
    [self.composerBox refreshLayout];
    self.stickToBottom = YES;

    [self cancelAckTimer];
    NSTimeInterval ackTimeout = images.count > 0 ? 30.0 : 3.0;
    self.ackTimer = [self scheduleTimerWithInterval:ackTimeout selector:@selector(ackTimeoutFired) repeats:NO];

    NSMutableDictionary *action = [NSMutableDictionary dictionaryWithDictionary:@{
        @"type": @"send",
        @"active": pending.active,
        @"text": pending.text,
        @"token": pending.token
    }];
    if (images.count > 0) {
        NSMutableArray *payload = [NSMutableArray arrayWithCapacity:images.count];
        for (WingDraftImage *image in images) {
            [payload addObject:@{
                @"name": image.name ?: @"image.png",
                @"mime": image.mime ?: @"image/png",
                @"base64": [image.data base64EncodedStringWithOptions:0] ?: @""
            }];
        }
        action[@"images"] = payload;
    }
    [self emitAction:action];

    [self layoutChatContent];
    [self refreshComposerUI];
    [self refreshHeaderUI];
    [self refreshTranscriptForceStick:YES];
    [self focusChatPanel];
    [self updateHandleAppearance];
}

- (void)stopRun {
    if (!self.snapshot.busy || self.snapshot.active.length == 0 || self.stopRequested) return;
    self.stopRequested = YES;
    [self emitAction:@{ @"type": @"stop", @"active": self.snapshot.active }];
    [self refreshHeaderUI];
    [self refreshComposerUI];
    [self updateHandleAppearance];
}

- (void)sendOrStopPressed:(id)sender {
    (void)sender;
    if (self.snapshot.busy) {
        [self stopRun];
    } else {
        [self sendComposerMessage];
    }
}

- (void)newChatPressed:(id)sender {
    (void)sender;
    if (self.chatsSwitcherVisible) {
        [self setChatsSwitcherVisible:NO focusComposer:NO];
    }
    [self cancelAckTimer];
    self.pendingSend = nil;
    self.localError = @"";
    self.stopRequested = NO;
    self.stickToBottom = YES;
    [self activateDraftForChat:@""];
    [self emitAction:@{ @"type": @"new" }];
    [self layoutChatContent];
    [self refreshComposerUI];
    [self refreshHeaderUI];
    [self refreshTranscriptForceStick:NO];
    [self focusChatPanel];
    [self updateHandleAppearance];
}

- (void)togglePinPressed:(id)sender {
    (void)sender;
    self.pinned = !self.pinned;
    [self refreshPinButton];
    if (self.pinned) {
        [self cancelCollapseTimer];
    } else {
        [self scheduleCollapseIfNeeded];
    }
}

- (void)openWingPressed:(id)sender {
    (void)sender;
    [self emitAction:@{ @"type": @"open" }];
    [self closeChatPanel];
}

- (void)closePanelPressed:(id)sender {
    (void)sender;
    [self closeChatPanel];
}

- (void)jumpToLatestPressed:(id)sender {
    (void)sender;
    self.stickToBottom = YES;
    [self updateJumpButton];
    [self scrollTranscriptToBottomAnimated:YES];
}

- (void)ackTimeoutFired {
    self.ackTimer = nil;
    if (!self.pendingSend) return;
    [self failPendingSendWithMessage:@"That message wasn't sent. Your draft is back."];
    [self layoutChatContent];
    [self refreshComposerUI];
    [self refreshHeaderUI];
    [self refreshTranscriptForceStick:NO];
    [self updateHandleAppearance];
}

- (void)failPendingSendWithMessage:(NSString *)message {
    if (!self.pendingSend) return;
    [self cancelAckTimer];
    WingPendingSend *pending = self.pendingSend;
    self.pendingSend = nil;
    self.localError = message ?: @"That message wasn't sent.";

    NSString *restored = pending.originalText ?: pending.text ?: @"";
    NSString *pendingKey = pending.active.length > 0 ? pending.active : @"";
    NSArray<WingDraftImage *> *pendingImages = pending.images ?: @[];
    if ([pendingKey isEqualToString:(self.draftKey ?: @"")]) {
        NSString *current = self.composerBox.textView.string ?: @"";
        if (current.length == 0) {
            [self setComposerText:restored];
        } else if (![current isEqualToString:restored]) {
            [self setComposerText:[restored stringByAppendingFormat:@"\n%@", current]];
        }
        if (pendingImages.count > 0) {
            NSArray<WingDraftImage *> *currentImages = [self currentDraftImages];
            NSArray<WingDraftImage *> *mergedImages = WingMergeDraftImages(pendingImages, currentImages);
            if (mergedImages.count > 0) {
                self.draftImages[pendingKey] = [mergedImages mutableCopy];
            } else {
                [self.draftImages removeObjectForKey:pendingKey];
            }
            [self.composerBox setDraftImages:mergedImages];
        }
        [self.composerBox refreshLayout];
        self.composerHeight = [self.composerBox preferredHeight];
    } else {
        // The user already moved to another chat: keep the failed text with the chat it came from.
        NSString *existing = self.drafts[pendingKey] ?: @"";
        NSString *merged = restored;
        if (existing.length > 0 && ![existing isEqualToString:restored]) {
            merged = [restored stringByAppendingFormat:@"\n%@", existing];
        }
        if (merged.length > 0) self.drafts[pendingKey] = [merged copy];
        if (pendingImages.count > 0) {
            NSArray<WingDraftImage *> *existingImages = self.draftImages[pendingKey] ?: @[];
            NSArray<WingDraftImage *> *mergedImages = WingMergeDraftImages(pendingImages, existingImages);
            if (mergedImages.count > 0) {
                self.draftImages[pendingKey] = [mergedImages mutableCopy];
            } else {
                [self.draftImages removeObjectForKey:pendingKey];
            }
        }
    }
}

#pragma mark Notch and completion

- (void)playCompletionChime {
    NSSound *sound = [NSSound soundNamed:@"Glass"];
    if (!sound) sound = [NSSound soundNamed:@"Ping"];
    if (!sound) sound = [NSSound soundNamed:@"Tink"];
    if (sound) [sound play];
}

- (void)endCompletionTransient {
    self.completionTransient = NO;
    [self.completionTimer invalidate];
    self.completionTimer = nil;
}

- (void)completionTimerFired {
    self.completionTimer = nil;
    self.completionTransient = NO;
    [self refreshNotch];
    [self updateHandleAppearance];
}

- (void)spinnerTimerFired {
    self.spinnerAngle = fmod(self.spinnerAngle + 9.0, 360.0);
    self.notchView.spinnerAngle = self.spinnerAngle;
    [self.notchView setNeedsDisplay:YES];
    self.handleView.spinnerAngle = self.spinnerAngle;
    [self.handleView setNeedsDisplay:YES];
}

- (void)refreshNotch {
    if (!self.notchPanel || !self.notchView) return;
    [self layoutNotchPanel];
    NSInteger running = MAX((NSInteger)0, self.snapshot.running);
    if (running == 0 && self.snapshot.busy) running = 1;
    BOOL enabled = self.snapshot.notch;
    BOOL showComplete = enabled && self.completionTransient && self.notchAvailable;
    BOOL showRunning = enabled && !showComplete && running > 0 && self.notchAvailable;
    BOOL shouldShow = showComplete || showRunning;

    WingNotchMode mode = showComplete ? WingNotchModeComplete : (showRunning ? WingNotchModeRunning : WingNotchModeHidden);
    self.notchView.mode = mode;
    self.notchView.runningCount = running;
    self.notchView.accentColor = self.accentColor;
    if (showComplete) {
        [self.notchView setAccessibilityElement:YES];
        [self.notchView setAccessibilityRole:NSAccessibilityStaticTextRole];
        [self.notchView setAccessibilityLabel:@"Wing response complete"];
    } else if (showRunning) {
        [self.notchView setAccessibilityElement:YES];
        [self.notchView setAccessibilityRole:NSAccessibilityStaticTextRole];
        [self.notchView setAccessibilityLabel:(running == 1
                                               ? @"Wing is running 1 response"
                                               : [NSString stringWithFormat:@"Wing is running %ld responses", (long)running])];
    } else {
        [self.notchView setAccessibilityElement:NO];
    }
    [self.notchView setNeedsDisplay:YES];

    if (shouldShow) {
        if (!self.notchPanel.isVisible) [self.notchPanel orderFrontRegardless];
    } else if (self.notchPanel.isVisible) {
        [self.notchPanel orderOut:nil];
    }
    BOOL handleWorking = self.stopRequested || self.snapshot.busy || self.snapshot.running > 0;
    if (showRunning || handleWorking) {
        [self startSpinner];
    } else {
        [self stopSpinner];
    }
}

#pragma mark Snapshot application

- (void)applySnapshotJSON:(NSString *)json {
    @autoreleasepool {
        WingSnapshot *snapshot = [WingSnapshot snapshotFromJSON:json];
        if (!snapshot) return;
        [self applySnapshot:snapshot];
    }
}

- (void)applySnapshot:(WingSnapshot *)next {
    [self startIfNeeded];
    WingSnapshot *old = self.snapshot;
    BOOL first = !self.hasSnapshot;
    // Streaming snapshots omit chats when the list is unchanged; only an explicit array replaces it.
    if (!next.hasChats) {
        next.chats = first ? @[] : (old.chats ?: @[]);
    }
    BOOL receivedPickers = next.pickers != nil;
    if (!receivedPickers) next.pickers = old.pickers;

    // Completion chime and transient check: only on a completion counter increment.
    if (next.completion > old.completion) {
        if (next.chime) [self playCompletionChime];
        self.completionTransient = YES;
        [self.completionTimer invalidate];
        self.completionTimer = [self scheduleTimerWithInterval:2.8 selector:@selector(completionTimerFired) repeats:NO];
    } else if (next.completion < old.completion || next.running > old.running) {
        [self endCompletionTransient];
    }

    BOOL dockSideChanged = first || ![old.dockSide isEqualToString:next.dockSide];
    // Decide whether the transcript should stick to the newest message.
    BOOL activeChanged = !first && ![old.active isEqualToString:next.active];
    BOOL providerChanged = !first && ![old.provider isEqualToString:next.provider];
    BOOL forceStick = first || activeChanged || (!old.busy && next.busy);
    if (!forceStick && next.messages.count > old.messages.count) {
        WingChatMessage *appended = next.messages.lastObject;
        if (appended && ([appended.role isEqualToString:@"user"] || [appended.role isEqualToString:@"notice"])) {
            forceStick = YES;
        }
    }

    // Clear per-chat UI state before resolving a pending send, so a send failure can surface its message.
    if (activeChanged) {
        self.localError = @"";
        self.stopRequested = NO;
    }
    if (providerChanged) {
        NSString *oldProviderError = WingImageProviderError(old.provider);
        if (oldProviderError.length > 0 && [self.localError isEqualToString:oldProviderError]) {
            self.localError = @"";
        }
    }
    if (first || activeChanged) {
        [self activateDraftForChat:next.active];
    }
    if (!next.busy) {
        self.stopRequested = NO;
    }

    // Resolve a pending panel send against the snapshot's ack / active chat / busy state.
    if (self.pendingSend) {
        WingPendingSend *pending = self.pendingSend;
        if (next.ack.length > 0 && [next.ack isEqualToString:pending.token]) {
            [self cancelAckTimer];
            if (next.imageError.length > 0) {
                [self failPendingSendWithMessage:next.imageError];
            } else {
                self.pendingSend = nil;
                self.localError = @"";
            }
        } else if (![next.active isEqualToString:pending.active]) {
            [self failPendingSendWithMessage:@"That message wasn't sent because the chat changed."];
        }
    }

    self.snapshot = next;
    self.hasSnapshot = YES;
    if (receivedPickers || activeChanged || providerChanged) [self refreshQuakePickers];

    // Accent updates.
    NSString *accentHex = next.accent.length > 0 ? next.accent : @"#4285f4";
    BOOL paletteChanged = ![(next.palette ?: @{}) isEqualToDictionary:(old.palette ?: @{})];
    if (paletteChanged || ![accentHex isEqualToString:self.accentHex] || !self.accentColor) {
        self.accentHex = accentHex;
        [self applyPanelPalette:next.palette];
        [self applyAccentColor:WingAccentFromHex(accentHex)];
    }

    // Dock setting: hide or reveal the edge handle and floating chat.
    if (!next.dock) {
        if (!self.quickChat && (self.chatVisible || self.pinned)) [self closeChatPanel];
        [self cancelHoverTimer];
        if (!self.quickChat) [self cancelCollapseTimer];
        if (self.handlePanel.isVisible) [self.handlePanel orderOut:nil];
    } else if (!self.handlePanel.isVisible) {
        [self.handlePanel orderFrontRegardless];
    }
    if (dockSideChanged) {
        [self layoutDockPanelsForce:NO];
    }

    [self refreshPinButton];
    [self refreshHeaderUI];
    [self refreshComposerUI];
    if (self.chatsSwitcherVisible) {
        [self.switcherView updateWithChats:self.snapshot.chats active:self.snapshot.active accent:self.accentColor];
    }
    if (self.chatVisible) {
        [self layoutChatContent];
        [self refreshTranscriptForceStick:forceStick];
    }
    [self refreshNotch];
    [self updateHandleAppearance];

    if (self.chatVisible && !self.chatPanel.isVisible) {
        [self presentChatOnHandleSpace];
    }
}

#pragma mark Text delegate

- (void)textDidChange:(NSNotification *)notification {
    if (notification.object != self.composerBox.textView) return;
    if (self.localError.length > 0) {
        self.localError = @"";
    }
    [self.composerBox refreshLayout];
    CGFloat preferred = [self.composerBox preferredHeight];
    BOOL resized = NO;
    if (fabs(preferred - self.composerHeight) > 0.25) {
        self.composerHeight = preferred;
        [self layoutChatContent];
        resized = YES;
    }
    [self refreshComposerUI];
    if (resized) [self refreshTranscriptForceStick:NO];
}

- (void)textDidBeginEditing:(NSNotification *)notification {
    if (notification.object != self.composerBox.textView) return;
    [self.composerBox setFocused:YES];
}

- (void)textDidEndEditing:(NSNotification *)notification {
    if (notification.object != self.composerBox.textView) return;
    [self.composerBox setFocused:NO];
}

- (BOOL)textView:(NSTextView *)textView doCommandBySelector:(SEL)commandSelector {
    if (textView != self.composerBox.textView) return NO;
    if (commandSelector == @selector(insertNewline:)) {
        NSEvent *event = [NSApp currentEvent];
        if ((event.modifierFlags & NSEventModifierFlagShift) != 0) return NO;
        if ([self canSendNow]) {
            [self sendComposerMessage];
            return YES;
        }
        NSString *text = textView.string ?: @"";
        if ([text stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].length == 0) {
            return YES;
        }
        return NO;
    }
    if (commandSelector == @selector(cancelOperation:)) {
        [self closeChatPanel];
        return YES;
    }
    return NO;
}

@end

#pragma mark - C contract

__attribute__((visibility("default")))
void wing_snapshot(const char *json) {
    if (json == NULL) return;
    @autoreleasepool {
        NSString *text = [NSString stringWithUTF8String:json];
        if (!text) return;
        if (![NSThread isMainThread]) {
            dispatch_async(dispatch_get_main_queue(), ^{
                @autoreleasepool {
                    [[WingPanelController sharedController] applySnapshotJSON:text];
                }
            });
            return;
        }
        [[WingPanelController sharedController] applySnapshotJSON:text];
    }
}

__attribute__((constructor))
static void WingPanelsBootstrap(void) {
    @autoreleasepool {
        dispatch_async(dispatch_get_main_queue(), ^{
            @autoreleasepool {
                [[WingPanelController sharedController] startIfNeeded];
            }
        });
    }
}
