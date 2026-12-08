// User status (Hello): the sheet that sets or clears your status, and the emoji badge beside a name that shows the
// status in a popover on tap.

import SwiftUI

public struct StatusSheet: View {
    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    private enum ClearAfter: Hashable {
        case keep, never, minutes30, hour1, hours4, today, week
    }

    @State private var emoji = ""
    @State private var text = ""
    @State private var clearAfter = ClearAfter.never
    @State private var error: String?
    @State private var isSaving = false

    public init() {}

    private var current: Status? {
        store.currentUser?.status.flatMap { $0.isShown(at: .now) ? $0 : nil }
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Emoji", text: $emoji, prompt: Text("💬"))
                        .accessibilityIdentifier("status.emoji")
                    TextField("Status", text: $text, prompt: Text("At booth B12"))
                        .accessibilityIdentifier("status.text")
                    Picker("Clear after", selection: $clearAfter) {
                        if let expiresAt = current?.expiresAt {
                            Text("Keep until \(TimeFormatting.statusUntil(expiresAt, use24Hour: store.use24HourClock))")
                                .tag(ClearAfter.keep)
                        }
                        Text("Never").tag(ClearAfter.never)
                        Text("30 minutes").tag(ClearAfter.minutes30)
                        Text("1 hour").tag(ClearAfter.hour1)
                        Text("4 hours").tag(ClearAfter.hours4)
                        Text("Today").tag(ClearAfter.today)
                        Text("This week").tag(ClearAfter.week)
                    }
                    if let error {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(Theme.destructive)
                    }
                }
                if current != nil {
                    Section {
                        Button("Clear status", role: .destructive) {
                            Task { await run { try await store.clearStatus() } }
                        }
                    }
                }
            }
            .navigationTitle("Set status")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        let trimmedEmoji = emoji.trimmingCharacters(in: .whitespaces)
                        let trimmedText = text.trimmingCharacters(in: .whitespaces)
                        let until = endDate()
                        Task {
                            await run {
                                try await store.setStatus(
                                    text: trimmedText,
                                    emoji: trimmedEmoji.isEmpty ? nil : trimmedEmoji,
                                    expiresAt: until
                                )
                            }
                        }
                    }
                    .disabled(isSaving || text.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("status.save")
                }
            }
            .onAppear {
                emoji = current?.emoji ?? ""
                text = current?.text ?? ""
                clearAfter = current?.expiresAt == nil ? .never : .keep
            }
        }
    }

    private func run(_ action: () async throws -> Void) async {
        isSaving = true
        defer { isSaving = false }
        do {
            try await action()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// When the chosen "Clear after" ends; nil for never. A week ends at the start of Monday.
    private func endDate() -> Date? {
        let now = Date()
        let calendar = Calendar.current
        switch clearAfter {
        case .keep: return current?.expiryDate
        case .never: return nil
        case .minutes30: return now.addingTimeInterval(30 * 60)
        case .hour1: return now.addingTimeInterval(60 * 60)
        case .hours4: return now.addingTimeInterval(4 * 60 * 60)
        case .today: return calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now))
        case .week: return calendar.nextDate(after: now, matching: DateComponents(weekday: 2), matchingPolicy: .nextTime)
        }
    }
}

/// The status emoji beside a name. It disappears when the status expires; a tap shows the text and end time.
public struct StatusBadge: View {
    let status: Status
    let use24HourClock: Bool
    @State private var showing = false

    public var body: some View {
        TimelineView(.everyMinute) { context in
            if status.isShown(at: context.date) {
                Button {
                    showing = true
                } label: {
                    Text(status.shownEmoji)
                        .font(.footnote)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Status: \(status.text)")
                .popover(isPresented: $showing) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(status.shownEmoji) \(status.text)")
                            .font(.subheadline)
                        if let expiresAt = status.expiresAt {
                            Text("Until \(TimeFormatting.statusUntil(expiresAt, use24Hour: use24HourClock))")
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryText)
                        }
                    }
                    .padding(12)
                    .presentationCompactAdaptation(.popover)
                }
            }
        }
    }
}
