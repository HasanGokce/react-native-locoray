import Foundation
import SQLite3

final class LocationStore {
  private var database: OpaquePointer?
  private let lock = NSLock()
  init() throws {
    var folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("OpenLocation", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var values = URLResourceValues(); values.isExcludedFromBackup = true
    try folder.setResourceValues(values)
    let file = folder.appendingPathComponent("locations.sqlite")
    guard sqlite3_open(file.path, &database) == SQLITE_OK else { throw failure() }
    try execute("CREATE TABLE IF NOT EXISTS locations (sequence INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)")
    try execute("CREATE TABLE IF NOT EXISTS history (sequence INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)")
    try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: file.path)
  }
  deinit { sqlite3_close(database) }
  private func failure() -> NSError { NSError(domain: "OpenLocationStore", code: 1, userInfo: [NSLocalizedDescriptionKey: "LOCAL_STORAGE_FAILED"]) }
  private func execute(_ sql: String) throws {
    guard sqlite3_exec(database, sql, nil, nil, nil) == SQLITE_OK else { throw failure() }
  }
  func append(_ table: String, _ record: [String: Any], max: Int) throws {
    precondition(table == "locations" || table == "history")
    lock.lock(); defer { lock.unlock() }
    let payload = String(data: try JSONSerialization.data(withJSONObject: record), encoding: .utf8)!
    try execute("BEGIN IMMEDIATE")
    do {
      var statement: OpaquePointer?
      guard sqlite3_prepare_v2(database, "INSERT INTO \(table)(payload) VALUES (?)", -1, &statement, nil) == SQLITE_OK else { throw failure() }
      defer { sqlite3_finalize(statement) }
      let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
      guard sqlite3_bind_text(statement, 1, payload, -1, transient) == SQLITE_OK, sqlite3_step(statement) == SQLITE_DONE else { throw failure() }
      try execute("DELETE FROM \(table) WHERE sequence NOT IN (SELECT sequence FROM \(table) ORDER BY sequence DESC LIMIT \(max))")
      try execute("COMMIT")
    } catch { try? execute("ROLLBACK"); throw error }
  }
  func read(_ table: String, limit: Int) throws -> [[String: Any]] {
    precondition(table == "locations" || table == "history")
    guard (1...1000).contains(limit) else { throw failure() }
    lock.lock(); defer { lock.unlock() }
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(database, "SELECT payload FROM \(table) ORDER BY sequence DESC LIMIT \(limit)", -1, &statement, nil) == SQLITE_OK else { throw failure() }
    defer { sqlite3_finalize(statement) }
    var records: [[String: Any]] = []
    var result = sqlite3_step(statement)
    while result == SQLITE_ROW {
      let text = String(cString: sqlite3_column_text(statement, 0))
      records.append(try JSONSerialization.jsonObject(with: Data(text.utf8)) as! [String: Any])
      result = sqlite3_step(statement)
    }
    guard result == SQLITE_DONE else { throw failure() }
    return records
  }
  func clear() throws { lock.lock(); defer { lock.unlock() }; try execute("DELETE FROM locations") }
}
