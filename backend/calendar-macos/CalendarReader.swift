import AppKit
import EventKit

@main
struct CalendarReader {
    @MainActor static func main() async {
        let args = CommandLine.arguments
        guard args.count >= 2 else { exit(1) }
        let store = EKEventStore()
        if args[1] == "choose" {
            let app = NSApplication.shared
            app.setActivationPolicy(.accessory)
            app.activate(ignoringOtherApps: true)
            guard (try? await store.requestFullAccessToEvents()) == true else { exit(2) }
            let calendars = store.calendars(for: .event).sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
            guard !calendars.isEmpty else { exit(3) }
            let picker = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 330, height: 28))
            for calendar in calendars {
                let item = NSMenuItem(title: "\(calendar.title) — \(calendar.source.title)", action: nil, keyEquivalent: "")
                picker.menu?.addItem(item)
            }
            picker.selectItem(at: 0)
            let alert = NSAlert()
            alert.messageText = "Choose a calendar for Kanflow"
            alert.informativeText = "Remember this calendar for your Kanflow account until you remove it. Only titles and times are shared. Events stay read-only."
            alert.accessoryView = picker
            alert.addButton(withTitle: "Connect")
            alert.addButton(withTitle: "Cancel")
            app.activate(ignoringOtherApps: true)
            guard alert.runModal() == .alertFirstButtonReturn, picker.indexOfSelectedItem >= 0 else { exit(4) }
            let calendar = calendars[picker.indexOfSelectedItem]
            output(["id": calendar.calendarIdentifier, "label": calendar.title])
        } else if args[1] == "events", args.count == 5,
                  EKEventStore.authorizationStatus(for: .event) == .fullAccess,
                  let calendar = store.calendar(withIdentifier: args[2]),
                  let from = Double(args[3]), let to = Double(args[4]) {
            let range = store.predicateForEvents(withStart: Date(timeIntervalSince1970: from / 1000),
                end: Date(timeIntervalSince1970: to / 1000), calendars: [calendar])
            let items = store.events(matching: range).filter { $0.status != .canceled }.map { event -> [String: Any] in
                ["title": event.title ?? "Busy", "start": Int64(event.startDate.timeIntervalSince1970 * 1000),
                 "end": Int64(event.endDate.timeIntervalSince1970 * 1000), "allDay": event.isAllDay]
            }
            output(items)
        } else { exit(2) }
    }

    static func output(_ value: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { exit(1) }
        FileHandle.standardOutput.write(data)
    }
}
