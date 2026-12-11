// A crop step for a profile photo: the user drags and pinches the picked image inside a circle, and gets a
// 256 px square JPEG of the area inside it.

import SwiftUI
import UIKit

public struct PhotoCropView: View {
    let image: UIImage
    let onSave: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    private let view: CGFloat = 280
    @State private var zoom: CGFloat = 1
    @State private var offset: CGSize = .zero
    @GestureState private var pinch: CGFloat = 1
    @GestureState private var drag: CGSize = .zero

    /// The image's size at zoom 1, when its shorter side fills the circle.
    private var baseSize: CGSize {
        let scale = view / min(image.size.width, image.size.height)
        return CGSize(width: image.size.width * scale, height: image.size.height * scale)
    }

    /// Keeps the image covering the whole circle.
    private func clamped(_ o: CGSize, zoom z: CGFloat) -> CGSize {
        let maxX = (baseSize.width * z - view) / 2
        let maxY = (baseSize.height * z - view) / 2
        return CGSize(width: min(maxX, max(-maxX, o.width)), height: min(maxY, max(-maxY, o.height)))
    }

    public var body: some View {
        let z = min(4, max(1, zoom * pinch))
        let o = clamped(CGSize(width: offset.width + drag.width, height: offset.height + drag.height), zoom: z)
        NavigationStack {
            VStack(spacing: 24) {
                Image(uiImage: image)
                    .resizable()
                    .frame(width: baseSize.width * z, height: baseSize.height * z)
                    .offset(o)
                    .frame(width: view, height: view)
                    .clipped()
                    .overlay(
                        Rectangle()
                            .fill(Color.black.opacity(0.55))
                            .mask(Rectangle().overlay(Circle().blendMode(.destinationOut)).compositingGroup())
                    )
                    .clipShape(RoundedRectangle(cornerRadius: Theme.innerRadius))
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture()
                            .updating($drag) { value, state, _ in state = value.translation }
                            .onEnded { value in
                                offset = clamped(
                                    CGSize(width: offset.width + value.translation.width, height: offset.height + value.translation.height),
                                    zoom: zoom
                                )
                            }
                            .simultaneously(
                                with: MagnifyGesture()
                                    .updating($pinch) { value, state, _ in state = value.magnification }
                                    .onEnded { value in
                                        let next = min(4, max(1, zoom * value.magnification))
                                        let ratio = next / zoom
                                        zoom = next
                                        offset = clamped(CGSize(width: offset.width * ratio, height: offset.height * ratio), zoom: next)
                                    }
                            )
                    )
                    .accessibilityLabel("Your photo inside the circle")
                Slider(value: $zoom, in: 1...4)
                    .onChange(of: zoom) { old, new in
                        let ratio = new / old
                        offset = clamped(CGSize(width: offset.width * ratio, height: offset.height * ratio), zoom: new)
                    }
                    .accessibilityLabel("Zoom")
                    .padding(.horizontal)
                Spacer()
            }
            .padding(.top, 24)
            .navigationTitle("Move and zoom")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        if let data = render(zoom: z, offset: o) { onSave(data) }
                        dismiss()
                    }
                }
            }
        }
    }

    /// Draws the area inside the circle into a square of up to 1024 px; the server makes both photo sizes from it.
    private func render(zoom z: CGFloat, offset o: CGSize) -> Data? {
        let out: CGFloat = 1024
        let k = out / view
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let w = baseSize.width * z * k
        let h = baseSize.height * z * k
        let origin = CGPoint(x: (out - w) / 2 + o.width * k, y: (out - h) / 2 + o.height * k)
        return UIGraphicsImageRenderer(size: CGSize(width: out, height: out), format: format).jpegData(withCompressionQuality: 0.85) { _ in
            image.draw(in: CGRect(origin: origin, size: CGSize(width: w, height: h)))
        }
    }
}
