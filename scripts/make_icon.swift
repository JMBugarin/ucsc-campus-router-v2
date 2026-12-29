import AppKit

// Draws every icon picture of the web app and the phone app from web/public/icon.svg.
// Usage, on a Mac, from the root of the repository: swift scripts/make_icon.swift

let svg = try String(contentsOfFile: "web/public/icon.svg", encoding: .utf8)

func part(_ pattern: String) -> String {
    guard let found = svg.range(of: pattern, options: .regularExpression) else { fatalError("icon.svg has no \(pattern)") }
    return String(svg[found])
}

let start = part("<svg[^>]*>")
let gradient = part("<defs>.*</defs>")
let ground = part("<rect[^>]*/>")
let pin = part("<path[^>]*/>")
let hole = part("<circle[^>]*/>")
let square = ground.replacingOccurrences(of: #" rx="\d+""#, with: "", options: .regularExpression)

/// The size of the drawing. Its pin is 320 high and has its middle at 256, 256.
let box: CGFloat = 512

/// Draws `parts` so that `side` units of the drawing, around its middle, fill `pixels`. App stores want no transparency.
func write(_ parts: [String], _ pixels: Int, side: CGFloat = box, opaque: Bool = false, to path: String, then: (CGContext) -> Void = { _ in }) throws {
    let drawing = NSImage(data: Data((start + parts.joined() + "</svg>").utf8))!
    let context = CGContext(
        data: nil, width: pixels, height: pixels, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: (opaque ? CGImageAlphaInfo.noneSkipLast : .premultipliedLast).rawValue)!
    let scale = CGFloat(pixels) / side
    context.scaleBy(x: scale, y: scale)
    context.translateBy(x: (side - box) / 2, y: (side - box) / 2)
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
    drawing.draw(in: NSRect(x: 0, y: 0, width: box, height: box))
    then(context)
    try NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

let whole = [gradient, ground, pin, hole]
for size in [192, 512] { try write(whole, size, to: "web/public/icon-\(size).png") }

let images = "mobile/assets/images"
try write([gradient, square, pin, hole], 1024, opaque: true, to: "\(images)/icon.png")
try write(whole, 512, to: "\(images)/splash-icon.png")

// Android shows 72 of the 108 units of a layer and can move the layers, so the pin stays small and the green has no edge.
let layer = box * 108 / 72
try write([pin, hole], 1024, side: layer, to: "\(images)/android-icon.png")
try write([gradient, square], 1024, opaque: true, to: "\(images)/android-icon-background.png")

// Android draws only the shape of a themed icon and of a notification icon, so the middle of the pin is a hole.
let white = pin.replacingOccurrences(of: #" fill-opacity="[^"]*""#, with: "", options: .regularExpression)
func cutHole(_ context: CGContext) {
    context.setBlendMode(.clear)
    context.fillEllipse(in: CGRect(x: 214, y: box - 242, width: 84, height: 84))
}
try write([white], 432, side: layer, to: "\(images)/android-icon-monochrome.png", then: cutHole)
try write([white], 96, side: 384, to: "\(images)/notification-icon.png", then: cutHole)
