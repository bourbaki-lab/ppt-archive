// The icon: one sheet with a turned-up corner, in the one accent colour, on an off-white tile.
// usage: icon <out.png>
import Cocoa

let side = 1024
let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
let draw = NSGraphicsContext(bitmapImageRep: image)!.cgContext
func color(_ hex: Int, _ alpha: CGFloat = 1) -> CGColor { CGColor(srgbRed: CGFloat(hex >> 16) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha) }

// The Mac's icon tile.
let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
let shape = CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil)
draw.saveGState()
draw.setShadow(offset: CGSize(width: 0, height: -12), blur: 30, color: color(0x3a2a1c, 0.32))
draw.addPath(shape)
draw.setFillColor(color(0xf8f3ea))
draw.fillPath()
draw.restoreGState()
draw.addPath(shape)
draw.clip()
draw.drawLinearGradient(CGGradient(colorsSpace: nil, colors: [color(0xfdfaf4), color(0xf1e9dc)] as CFArray, locations: nil)!, start: CGPoint(x: 0, y: tile.maxY), end: CGPoint(x: 0, y: tile.minY), options: [])

// The sheet lies a little askew, as if just put down. Drawn around its own middle.
draw.translateBy(x: tile.midX, y: tile.midY)
draw.rotate(by: 5 * .pi / 180)
let sheet = CGRect(x: -324, y: -238, width: 648, height: 476), round: CGFloat = 38, fold: CGFloat = 172
let paper = CGMutablePath()
paper.move(to: CGPoint(x: sheet.minX + round, y: sheet.maxY))
paper.addArc(tangent1End: CGPoint(x: sheet.maxX, y: sheet.maxY), tangent2End: CGPoint(x: sheet.maxX, y: sheet.minY), radius: round)
paper.addLine(to: CGPoint(x: sheet.maxX, y: sheet.minY + fold))
paper.addLine(to: CGPoint(x: sheet.maxX - fold, y: sheet.minY))
paper.addArc(tangent1End: CGPoint(x: sheet.minX, y: sheet.minY), tangent2End: CGPoint(x: sheet.minX, y: sheet.maxY), radius: round)
paper.addArc(tangent1End: CGPoint(x: sheet.minX, y: sheet.maxY), tangent2End: CGPoint(x: sheet.maxX, y: sheet.maxY), radius: round)
paper.closeSubpath()
draw.saveGState()
draw.setShadow(offset: CGSize(width: 0, height: -16), blur: 34, color: color(0x6b2410, 0.34))
draw.addPath(paper)
draw.setFillColor(color(0xe4572e))
draw.fillPath()
draw.restoreGState()

// What is written on it: a title and one line.
draw.setFillColor(color(0xfdf8ef))
for (y, width, height) in [(70, 380, 88), (-62, 236, 60)] as [(CGFloat, CGFloat, CGFloat)] {
  draw.addPath(CGPath(roundedRect: CGRect(x: sheet.minX + 84, y: y, width: width, height: height), cornerWidth: height / 2, cornerHeight: height / 2, transform: nil))
  draw.fillPath()
}

// The corner turned up, showing the back of the sheet.
let back = CGMutablePath()
back.move(to: CGPoint(x: sheet.maxX, y: sheet.minY + fold))
back.addArc(tangent1End: CGPoint(x: sheet.maxX - fold, y: sheet.minY + fold), tangent2End: CGPoint(x: sheet.maxX - fold, y: sheet.minY), radius: 26)
back.addLine(to: CGPoint(x: sheet.maxX - fold, y: sheet.minY))
back.closeSubpath()
draw.setShadow(offset: CGSize(width: -5, height: 7), blur: 16, color: color(0x6b2410, 0.4))
draw.addPath(back)
draw.setFillColor(color(0xf9c9b6))
draw.fillPath()

try! image.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
