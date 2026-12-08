// A full-screen image viewer, as in Photos: side swipes turn to the previous or next image of the channel,
// and the close button, a tap beside the image or a vertical swipe closes it.

import SwiftUI

struct ViewerImage: Identifiable {
    let id: String
    let url: URL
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
                    page(item).tag(item.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .ignoresSafeArea()
            .offset(y: drag)
            .simultaneousGesture(swipeAway)
            bar.opacity(drag == 0 ? 1 : 0)
        }
        .opacity(leaving ? 0 : 1)
        .presentationBackground(.clear)
        .accessibilityAction(.escape) { back() }
    }

    private func page(_ item: ViewerImage) -> some View {
        ZStack {
            Color.clear.contentShape(Rectangle()).onTapGesture { back() }
            AsyncImage(url: item.url) { image in
                image.resizable().aspectRatio(contentMode: .fit).onTapGesture {}
            } placeholder: {
                ProgressView().tint(.white)
            }
            .accessibilityLabel(item.name)
        }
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

    /// A vertical drag carries the image with the finger; a long or fast swipe closes, a short one puts it back.
    private var swipeAway: some Gesture {
        DragGesture(minimumDistance: 10)
            .onChanged { value in
                if drag != 0 || abs(value.translation.height) > abs(value.translation.width) {
                    drag = value.translation.height
                }
            }
            .onEnded { value in
                guard drag != 0 else { return }
                if abs(drag) > 100 || abs(value.predictedEndTranslation.height) > 300 {
                    let away = UIScreen.main.bounds.height * (drag < 0 ? -1 : 1)
                    withAnimation(.easeOut(duration: 0.2)) { drag = away }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2, execute: close)
                } else {
                    withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
                }
            }
    }

    /// Everything fades in 0.15 s, then the cover goes.
    private func back() {
        withAnimation(.easeOut(duration: 0.15)) { leaving = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: close)
    }
}
