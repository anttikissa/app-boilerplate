// A full-screen image viewer, as in Photos: side swipes turn to the previous or next image of the channel,
// pinch and double tap zoom, and the close button, a tap beside the image or a vertical swipe closes it.

import SwiftUI
import UIKit

struct ViewerImage: Identifiable {
    let id: String
    let url: URL
    let w: Int
    let h: Int
    let name: String
    let author: String
    let time: String
}

struct ImageViewer: View {
    let items: [ViewerImage]
    let close: () -> Void
    @State private var current: String
    @State private var drag: CGFloat = 0
    @State private var leaving = false

    init(items: [ViewerImage], start: String, close: @escaping () -> Void) {
        self.items = items
        self.close = close
        _current = State(initialValue: start)
    }

    var body: some View {
        ZStack {
            Color.black.opacity(1 - min(abs(drag) / 500, 1)).ignoresSafeArea()
            TabView(selection: $current) {
                ForEach(items) { item in
                    ViewerPage(item: item, onTapBeside: back, onSwipe: swiped)
                        .modifier(Carried(y: drag).ignoredByLayout())
                        .tag(item.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .ignoresSafeArea()
            if drag == 0 { bar }
        }
        .opacity(leaving ? 0 : 1)
        .presentationBackground(.clear)
        .accessibilityAction(.escape) { back() }
    }

    private var bar: some View {
        HStack {
            Color.clear.frame(width: 44, height: 44)
            Spacer(minLength: 12)
            if let item = items.first(where: { $0.id == current }) {
                VStack(spacing: 1) {
                    Text(item.author).font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                    Text(item.time).font(.caption).foregroundStyle(.white.opacity(0.7))
                }
                .lineLimit(1)
                .padding(.horizontal, 18)
                .frame(height: 44)
                .background(Capsule().fill(.black.opacity(0.5)))
                .accessibilityElement(children: .combine)
            }
            Spacer(minLength: 12)
            Button(action: back) {
                Image(systemName: "xmark")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(.black.opacity(0.5)))
            }
            .accessibilityLabel("Close")
        }
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .frame(maxHeight: .infinity, alignment: .top)
    }

    /// Follows the finger; at release, carries the image off the screen and closes, or puts it back.
    private func swiped(_ y: CGFloat, _ done: Bool?) {
        guard let done else { return drag = y }
        if done {
            let away = UIScreen.main.bounds.height * (y < 0 ? -1 : 1)
            withAnimation(.easeOut(duration: 0.2)) { drag = away }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: close)
        } else {
            withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
        }
    }

    /// Everything fades in 0.15 s, then the cover goes.
    private func back() {
        withAnimation(.easeOut(duration: 0.15)) { leaving = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: close)
    }
}

/// Moves a viewer page with the finger, unseen by layout: a page that layout moves gets a new safe area, and so a new
/// height, on each step of the drag.
private struct Carried: GeometryEffect {
    var y: CGFloat
    var animatableData: CGFloat {
        get { y }
        set { y = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform { ProjectionTransform(CGAffineTransform(translationX: 0, y: y)) }
}

/// One image, with a spinner until it loads.
private struct ViewerPage: View {
    let item: ViewerImage
    let onTapBeside: () -> Void
    let onSwipe: (CGFloat, Bool?) -> Void
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            ZoomImage(
                image: image, size: CGSize(width: item.w, height: item.h), label: item.name,
                onTapBeside: onTapBeside, onSwipe: onSwipe
            )
            .ignoresSafeArea()
            if image == nil { ProgressView().tint(.white) }
        }
        .task {
            if let (data, _) = try? await URLSession.shared.data(from: item.url) { image = UIImage(data: data) }
        }
    }
}

/// The system scroll view's own zoom: pinch, double tap, and pan while zoomed.
private struct ZoomImage: UIViewRepresentable {
    let image: UIImage?
    let size: CGSize
    let label: String
    let onTapBeside: () -> Void
    let onSwipe: (CGFloat, Bool?) -> Void

    func makeUIView(context: Context) -> ZoomScroll {
        let view = ZoomScroll(size: size, label: label, onTapBeside: onTapBeside)
        view.addGestureRecognizer(SwipeAway(moved: onSwipe) { [weak view] in
            guard let view else { return false }
            return view.zoomScale <= view.minimumZoomScale
        })
        return view
    }

    func updateUIView(_ view: ZoomScroll, context: Context) {
        view.photo.image = image
    }
}

/// A vertical drag of the unzoomed image moves it with the finger; at release, a long or fast swipe closes.
/// It starts only on vertical moves, so side swipes still turn pages.
private final class SwipeAway: UIPanGestureRecognizer, UIGestureRecognizerDelegate {
    private let moved: (CGFloat, Bool?) -> Void
    private let allowed: () -> Bool

    init(moved: @escaping (CGFloat, Bool?) -> Void, allowed: @escaping () -> Bool) {
        self.moved = moved
        self.allowed = allowed
        super.init(target: nil, action: nil)
        maximumNumberOfTouches = 1
        addTarget(self, action: #selector(pan))
        delegate = self
    }

    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        let v = velocity(in: view)
        return allowed() && abs(v.y) > abs(v.x)
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    @objc private func pan() {
        let y = translation(in: view).y
        switch state {
        case .changed: moved(y, nil)
        case .ended: moved(y, abs(y) > 100 || abs(velocity(in: view).y) > 800)
        case .cancelled, .failed: moved(0, false)
        default: break
        }
    }
}

private final class ZoomScroll: UIScrollView, UIScrollViewDelegate {
    let photo = UIImageView()
    private let size: CGSize
    private let onTapBeside: () -> Void
    private var viewport = CGSize.zero

    init(size: CGSize, label: String, onTapBeside: @escaping () -> Void) {
        self.size = CGSize(width: max(size.width, 1), height: max(size.height, 1))
        self.onTapBeside = onTapBeside
        super.init(frame: .zero)
        delegate = self
        showsHorizontalScrollIndicator = false
        showsVerticalScrollIndicator = false
        contentInsetAdjustmentBehavior = .never
        photo.frame = CGRect(origin: .zero, size: self.size)
        photo.isAccessibilityElement = true
        photo.accessibilityLabel = label
        addSubview(photo)
        contentSize = self.size
        let double = UITapGestureRecognizer(target: self, action: #selector(doubleTap))
        double.numberOfTapsRequired = 2
        addGestureRecognizer(double)
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(singleTap)))
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.size != viewport, bounds.width > 0, bounds.height > 0 {
            viewport = bounds.size
            minimumZoomScale = min(bounds.width / size.width, bounds.height / size.height)
            maximumZoomScale = minimumZoomScale * 4
            zoomScale = minimumZoomScale
        }
        centerPhoto()
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { photo }

    func scrollViewDidZoom(_ scrollView: UIScrollView) {
        centerPhoto()
    }

    private func centerPhoto() {
        photo.center = CGPoint(
            x: max(bounds.width, photo.bounds.width * zoomScale) / 2,
            y: max(bounds.height, photo.bounds.height * zoomScale) / 2)
    }

    @objc private func singleTap(_ tap: UITapGestureRecognizer) {
        if !photo.frame.contains(tap.location(in: self)) { onTapBeside() }
    }

    /// Zooms to twice the fit around the tapped point; zoomed in, back to the fit.
    @objc private func doubleTap(_ tap: UITapGestureRecognizer) {
        if zoomScale > minimumZoomScale {
            setZoomScale(minimumZoomScale, animated: true)
            return
        }
        let scale = minimumZoomScale * 2
        let point = tap.location(in: photo)
        let w = bounds.width / scale
        let h = bounds.height / scale
        zoom(to: CGRect(x: point.x - w / 2, y: point.y - h / 2, width: w, height: h), animated: true)
    }
}
