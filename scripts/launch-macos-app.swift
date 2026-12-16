import AppKit
import Foundation

/// Launch an .app through Launch Services with an explicit environment.
/// A raw posix spawn from Node is a different TCC client than the bundle
/// listed in Screen Recording, so the switch stays on while capture stays denied.
/// stdin: JSON object of string environment variables.

guard CommandLine.arguments.count == 3 else {
    fputs("usage: launch-macos-app <app-path> <argument>\n", stderr)
    exit(2)
}

let appPath = CommandLine.arguments[1]
let argument = CommandLine.arguments[2]
let envData = FileHandle.standardInput.readDataToEndOfFile()

let env: [String: String]
do {
    guard let decoded = try JSONSerialization.jsonObject(with: envData) as? [String: String] else {
        fputs("launch env must be a string map\n", stderr)
        exit(2)
    }
    env = decoded
} catch {
    fputs("launch env json: \(error.localizedDescription)\n", stderr)
    exit(2)
}

let config = NSWorkspace.OpenConfiguration()
config.arguments = [argument]
config.environment = env
config.createsNewApplicationInstance = true
config.activates = true

NSWorkspace.shared.openApplication(
    at: URL(fileURLWithPath: appPath),
    configuration: config
) { running, error in
    if let error {
        fputs("\(error.localizedDescription)\n", stderr)
        exit(1)
    }
    if running == nil {
        fputs("app did not start\n", stderr)
        exit(1)
    }
    exit(0)
}

dispatchMain()
