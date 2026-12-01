// The Android upload key: made, kept and used inside this process. Run from the repo root:
//
//   swift -suppress-warnings tools/android-key.swift make --login
//   swift -suppress-warnings tools/android-key.swift make --keychain <file> [--out <dir>]
//   swift -suppress-warnings tools/android-key.swift sign --aab <file> --login
//   swift -suppress-warnings tools/android-key.swift sign --aab <file> --keychain <file> --cert <pem>
//   swift -suppress-warnings tools/android-key.swift has  (--login | --keychain <file>)
//   swift -suppress-warnings tools/android-key.swift cert (--login | --keychain <file> [--cert <pem>])
//   swift -suppress-warnings tools/android-key.swift rehearsal-scan --keychain <file> [--ready <path>]
//
// Exit codes: 0 ok, 1 refused or absent, 2 error or cannot tell. For has and cert, 1 means only "absent": every
// refusal there (no keychain flag, a path it will not open, a scratch HOME with --login, a locked keychain) is 2, so a
// caller never reads "absent" where the tool did not look. has: 0 one item, held as designed. cert: 0 one item whose
// fingerprint reads and matches the PEM when one is named, held as designed; 1 no item (the PEM's fingerprint is still
// printed); 2 anything else, a mismatch included. "As designed" means the item's decrypt access list trusts no app
// (--login) or does not trust every app (--keychain); has, cert and sign all read that list, never the secret. Every verb
// needs exactly one of --login and --keychain <file>. Nothing secret is printed, ever. (-suppress-warnings hides the
// deprecation notes for the file-based Keychain calls, macOS login Keychain helper for Mythseal.)
//
// Never click "Always Allow" on the dialog sign raises: it puts the program asking (the swift interpreter) on the item's
// access list, and from then on any swift script run by this account reads the whole key with no dialog. sign refuses
// to read a key whose list trusts any app, and fails after signing if the list changed during its own dialog.
//
// The key: RSA 4096, PKCS12, alias "upload", SHA256withRSA, 10950 days (Play wants validity past 2033-10-22), made by
// $JAVA_HOME/bin/keytool (JDK 21 or later; without JAVA_HOME, `java_home -v 21`). The store password is 32 bytes from
// SecRandomCopyBytes, hex-encoded here. One generic-password item, service "mythseal-android-upload", holds the
// password, the public certificate and the p12. Its comment attribute holds the certificate's SHA-256 (public), so
// `has` and `cert` read attributes only and never raise a dialog.
//
// --login: the login keychain of this account, opened by path (never "the default keychain"). The item trusts no
//   app, so every read raises a macOS dialog. The subject is the neutral "CN=Upload Key". make writes
//   android/ci/upload_certificate.pem and the line "upload-cert-sha256 <hex>" in android/ci/identity.txt
//   (committing them is the owner's act); sign refuses unless the key's certificate equals that PEM byte for byte.
//   Refused when HOME is not this account's home, so a rehearsal under a scratch HOME can never reach it.
// --keychain <file>: a scratch keychain file for rehearsal, outside every git work tree, never a login or system
//   keychain. The item trusts the program that made it (the swift interpreter), and this process allows no dialogs,
//   so rehearsal reads never prompt. The subject carries REHEARSAL, which the release guard refuses. Nothing is
//   written inside a git work tree: the PEM goes only to --out, and sign takes --cert <pem> and an AAB from outside.
//
// How the secret moves: it lives in buffers this process wipes on every exit path. keytool and jarsigner read the
// password as a line from a stdin pipe that is filled before they start; their argv and environment (a fixed minimal
// one) carry nothing secret. Their JVM runs with the attach mechanism and perf data off and no core dumps. The p12
// (ciphertext under the password) touches disk only while keytool or jarsigner needs it: a 0600 file in a fresh 0700
// mkdtemp folder, removed on success, failure, SIGINT, SIGTERM and SIGHUP. Only SIGKILL can leave that folder behind.
// Child output is captured, and only known lines are shown, never a line holding secret bytes.
//
// make refuses when any item for the service exists (it never overwrites a key) and undoes the item and the files it
// wrote if a later step fails or a signal arrives. sign refuses an AAB that already carries a JAR signature, signs in
// place with jarsigner -sigalg SHA256withRSA -digestalg SHA-256, then checks it with jarsigner -verify -strict and
// keytool -printcert -jarfile, and prints the signer's SHA-256 with match or MISMATCH. rehearsal-scan works only on a
// scratch keychain holding a REHEARSAL key: it reads text on stdin (ps samples taken while make or sign ran) and
// prints absent or PRESENT for the password and the p12 bytes, plus counts showing what the samples caught.

import CryptoKit
import Darwin
import Foundation
import Security

let service = "mythseal-android-upload"
let account = "upload"
let alias = "upload"
let loginDN = "CN=Upload Key"
let rehearsalDN = "CN=REHEARSAL Upload Key, OU=REHEARSAL"
let validityDays = 10950
let playFloor = "2033-10-22" // Play: the upload certificate must stay valid after this day
let rehearsalMark = Array("REHEARSAL".utf8)
let childMark = "MYTHSEAL_AKEY_CHILD=1" // public marker in every child's environment (lets the rehearsal see env)
let tempPrefix = "mythseal-akey."
let magic = Array("mythseal-android-upload/1\n".utf8)
let commentPrefix = "upload-cert-sha256 "

umask(0o077)
var noCore = rlimit(rlim_cur: 0, rlim_max: 0)
_ = setrlimit(RLIMIT_CORE, &noCore)

// MARK: - state shared with the signal thread

final class Secret {
    let base: UnsafeMutableRawPointer
    let count: Int
    init(_ n: Int) {
        count = n
        base = UnsafeMutableRawPointer.allocate(byteCount: max(n, 1), alignment: 16)
        memset(base, 0, max(n, 1))
        shared.locked { shared.secrets.append(self) }
    }
    var bytes: UnsafeRawBufferPointer { UnsafeRawBufferPointer(start: base, count: count) }
    func wipe() { _ = memset_s(base, max(count, 1), 0, max(count, 1)) }
}

final class Shared {
    let m: UnsafeMutablePointer<pthread_mutex_t> = {
        let p = UnsafeMutablePointer<pthread_mutex_t>.allocate(capacity: 1)
        pthread_mutex_init(p, nil)
        return p
    }()
    var child: pid_t = 0
    var signal: Int32 = 0
    var tempDir: String?
    var tempFiles: [String] = []
    var rollbacks: [() -> String?] = [] // each returns nil when undone, or what is left for a person to do
    var secrets: [Secret] = []
    var busy = false // a step that must finish or be undone is under way
    var quiet: Bool { tempDir == nil && rollbacks.isEmpty && !busy }
    func locked<T>(_ f: () -> T) -> T {
        pthread_mutex_lock(m)
        defer { pthread_mutex_unlock(m) }
        return f()
    }
}
let shared = Shared()

func say(_ s: String) { fputs(s + "\n", stdout); fflush(stdout) }
func note(_ s: String) { fputs("android-key: " + s + "\n", stderr) }

func removeTemp() {
    let (dir, files) = shared.locked { () -> (String?, [String]) in
        let r = (shared.tempDir, shared.tempFiles)
        shared.tempDir = nil
        shared.tempFiles = []
        return r
    }
    for f in files { unlink(f) }
    if let dir, rmdir(dir) != 0, errno != ENOENT {
        note("could not remove the temp folder \(dir) (it holds only ciphertext); delete it")
    }
}

func undo() {
    let rbs = shared.locked { () -> [() -> String?] in
        let r = shared.rollbacks
        shared.rollbacks = []
        return r
    }
    for rb in rbs.reversed() { if let left = rb() { note(left) } }
    removeTemp()
    for s in shared.locked({ shared.secrets }) { s.wipe() }
}

func end(_ code: Int32, _ message: String? = nil) -> Never {
    if let message { note(message) }
    undo()
    exit(code)
}
var refuseCode: Int32 = 1 // 2 for has and cert, where a refusal means "cannot tell", never "absent"
func refuse(_ m: String) -> Never { end(refuseCode, "refused: " + m) }
func fail(_ m: String) -> Never { end(2, m) }
func checkpoint() {
    let s = shared.locked { shared.signal }
    if s != 0 { end(2, "stopped by signal \(s); undone") }
}

// Signals become one byte on a pipe; a thread reads it. It kills the running child, and exits at once (after undo)
// when nothing is half done or on a second signal. Otherwise the main thread undoes at its next checkpoint.
enum SigPipe { static var w: Int32 = -1 }
var sigFds: [Int32] = [-1, -1]
guard pipe(&sigFds) == 0 else { fail("cannot make a pipe") }
_ = fcntl(sigFds[0], F_SETFD, FD_CLOEXEC)
_ = fcntl(sigFds[1], F_SETFD, FD_CLOEXEC)
SigPipe.w = sigFds[1]
let onSignal: @convention(c) (Int32) -> Void = { s in
    var b = UInt8(truncatingIfNeeded: s)
    _ = write(SigPipe.w, &b, 1)
}
for s in [SIGINT, SIGTERM, SIGHUP] {
    var sa = sigaction()
    sa.__sigaction_u = __sigaction_u(__sa_handler: onSignal)
    sigemptyset(&sa.sa_mask)
    sa.sa_flags = SA_RESTART
    _ = sigaction(s, &sa, nil)
}
signal(SIGPIPE, SIG_IGN)
let sigRead = sigFds[0]
Thread {
    var hits = 0
    while true {
        var b: UInt8 = 0
        let n = read(sigRead, &b, 1)
        if n < 0 && errno == EINTR { continue }
        if n <= 0 { return }
        hits += 1
        let (child, quiet) = shared.locked { () -> (pid_t, Bool) in
            shared.signal = Int32(b)
            return (shared.child, shared.quiet)
        }
        if child > 0 { kill(child, SIGKILL) }
        if quiet || hits >= 2 {
            note("stopped by signal \(b)")
            undo()
            _exit(2)
        }
    }
}.start()

// MARK: - small helpers

func k(_ s: CFString) -> String { s as String }
func realPath(_ p: String) -> String? {
    guard let r = realpath(p, nil) else { return nil }
    defer { free(r) }
    return String(cString: r)
}
func isDir(_ p: String) -> Bool { var st = stat(); return lstat(p, &st) == 0 && (st.st_mode & S_IFMT) == S_IFDIR }
func isFile(_ p: String) -> Bool { var st = stat(); return stat(p, &st) == 0 && (st.st_mode & S_IFMT) == S_IFREG }
func exists(_ p: String) -> Bool { var st = stat(); return lstat(p, &st) == 0 }
func parent(_ p: String) -> String { (p as NSString).deletingLastPathComponent }

/// The nearest folder at or above `path` (already resolved) that holds a `.git` entry, if any.
func gitTree(_ path: String) -> String? {
    var cur = path
    while true {
        if exists(cur == "/" ? "/.git" : cur + "/.git") { return cur }
        if cur == "/" || cur.isEmpty { return nil }
        cur = parent(cur)
    }
}

func hex(_ b: some Sequence<UInt8>) -> String { b.map { String(format: "%02x", $0) }.joined() }
func sha256(_ b: [UInt8]) -> String { hex(SHA256.hash(data: Data(b))) }
func colons(_ h: String) -> String {
    var parts: [String] = []
    var i = h.startIndex
    while i < h.endIndex { let j = h.index(i, offsetBy: 2); parts.append(String(h[i..<j]).uppercased()); i = j }
    return parts.joined(separator: ":")
}
func normHex(_ s: String) -> String { s.replacingOccurrences(of: ":", with: "").lowercased() }
func contains(_ hay: [UInt8], _ needle: UnsafeRawBufferPointer) -> Bool {
    guard needle.count > 0, hay.count >= needle.count else { return false }
    return hay.withUnsafeBytes { h in memmem(h.baseAddress!, h.count, needle.baseAddress!, needle.count) != nil }
}
func contains(_ hay: [UInt8], _ needle: [UInt8]) -> Bool { needle.withUnsafeBytes { contains(hay, $0) } }

func writeAll(_ fd: Int32, _ p: UnsafeRawPointer, _ n: Int) -> Bool {
    var off = 0
    while off < n {
        let w = write(fd, p + off, n - off)
        if w < 0 { if errno == EINTR { continue }; return false }
        off += w
    }
    return true
}
func writeAll(_ fd: Int32, _ b: [UInt8]) -> Bool { b.withUnsafeBytes { writeAll(fd, $0.baseAddress!, $0.count) } }
/// The password and a newline, as keytool and jarsigner read it from a pipe.
func writeLine(_ fd: Int32, _ s: Secret) -> Bool { writeAll(fd, s.base, s.count) && writeAll(fd, [0x0a]) }

/// Reads a whole regular file (no symlink) of at most `limit` bytes.
func readFile(_ path: String, limit: Int = 1 << 20) -> [UInt8]? {
    let fd = open(path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC)
    guard fd >= 0 else { return nil }
    defer { close(fd) }
    var st = stat()
    guard fstat(fd, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG, Int(st.st_size) <= limit else { return nil }
    var out = [UInt8](repeating: 0, count: Int(st.st_size))
    var off = 0
    while off < out.count {
        let r = out.withUnsafeMutableBytes { read(fd, $0.baseAddress! + off, $0.count - off) }
        if r < 0 { if errno == EINTR { continue }; return nil }
        if r == 0 { return nil }
        off += r
    }
    return out
}

/// Creates a new file (never replaces one) with exactly `mode`.
func writeNew(_ path: String, _ p: UnsafeRawPointer, _ n: Int, mode: mode_t) -> Bool {
    let fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, mode)
    guard fd >= 0 else { return false }
    let ok = fchmod(fd, mode) == 0 && writeAll(fd, p, n)
    return close(fd) == 0 && ok
}
func writeNew(_ path: String, _ b: [UInt8], mode: mode_t) -> Bool { b.withUnsafeBytes { writeNew(path, $0.baseAddress!, $0.count, mode: mode) } }

/// Lines split on LF bytes with a trailing CR dropped. (Swift reads "\r\n" as one Character, so splitting a String
/// on "\n" misses CRLF lines, which keytool's base64 body uses.)
func textLines(_ b: [UInt8]) -> [String] {
    b.split(separator: 0x0a, omittingEmptySubsequences: false).map { l in String(decoding: l.last == 0x0d ? l.dropLast() : l, as: UTF8.self) }
}

/// The DER bytes of a PEM holding exactly one certificate.
func pemToDer(_ pem: [UInt8]) -> [UInt8]? {
    guard pem.allSatisfy({ $0 < 0x80 }) else { return nil }
    let lines = textLines(pem)
    guard lines.filter({ $0 == "-----BEGIN CERTIFICATE-----" }).count == 1,
          lines.filter({ $0 == "-----END CERTIFICATE-----" }).count == 1,
          let b = lines.firstIndex(of: "-----BEGIN CERTIFICATE-----"),
          let e = lines.firstIndex(of: "-----END CERTIFICATE-----"), b < e,
          lines[..<b].allSatisfy({ $0.isEmpty }), lines[(e + 1)...].allSatisfy({ $0.isEmpty }),
          let d = Data(base64Encoded: lines[(b + 1)..<e].joined()), d.count > 100 else { return nil }
    return [UInt8](d)
}

// MARK: - children

let env = ProcessInfo.processInfo.environment
var childEnv = ["PATH=/usr/bin:/bin", "LANG=en_US.UTF-8", "LC_ALL=en_US.UTF-8", childMark]
let jvm = ["-J-Duser.language=en", "-J-Duser.country=US", "-J-Duser.timezone=UTC",
           "-J-XX:+DisableAttachMechanism", "-J-XX:-UsePerfData"]

struct Ran {
    let code: Int32 // exit status, or 128 + signal
    let out: [UInt8]
    let err: [UInt8]
    var all: [UInt8] { out + [0x0a] + err }
    var text: String { String(decoding: all, as: UTF8.self) }
}

/// Runs a program with a fixed environment. Its stdin is a pipe that `feed` fills before the program starts (so a
/// password is already waiting, and no terminal is ever involved), then closes. stdout and stderr are captured.
func run(_ argv: [String], timeout: Int = 600, feed: ((Int32) -> Bool)? = nil) -> Ran {
    var i: [Int32] = [-1, -1], o: [Int32] = [-1, -1], e: [Int32] = [-1, -1]
    guard pipe(&i) == 0, pipe(&o) == 0, pipe(&e) == 0 else { fail("cannot make pipes") }
    for fd in i + o + e { _ = fcntl(fd, F_SETFD, FD_CLOEXEC) }
    let fed = feed?(i[1]) ?? true
    close(i[1])
    guard fed else { for fd in [i[0], o[0], o[1], e[0], e[1]] { close(fd) }; fail("cannot fill a child's stdin") }

    var fa: posix_spawn_file_actions_t?
    posix_spawn_file_actions_init(&fa)
    posix_spawn_file_actions_adddup2(&fa, i[0], 0)
    posix_spawn_file_actions_adddup2(&fa, o[1], 1)
    posix_spawn_file_actions_adddup2(&fa, e[1], 2)
    var at: posix_spawnattr_t?
    posix_spawnattr_init(&at)
    var none = sigset_t(); sigemptyset(&none)
    posix_spawnattr_setsigmask(&at, &none)
    var defaults = sigset_t(); sigemptyset(&defaults)
    for s in [SIGINT, SIGTERM, SIGHUP, SIGPIPE, SIGQUIT] { sigaddset(&defaults, s) }
    posix_spawnattr_setsigdefault(&at, &defaults)
    posix_spawnattr_setflags(&at, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF))
    let cargv: [UnsafeMutablePointer<CChar>?] = argv.map { strdup($0) } + [nil]
    let cenv: [UnsafeMutablePointer<CChar>?] = childEnv.map { strdup($0) } + [nil]
    var pid: pid_t = 0
    let rc = shared.locked { () -> Int32 in
        let r = posix_spawn(&pid, argv[0], &fa, &at, cargv, cenv)
        if r == 0 { shared.child = pid }
        return r
    }
    cargv.forEach { free($0) }
    cenv.forEach { free($0) }
    posix_spawn_file_actions_destroy(&fa)
    posix_spawnattr_destroy(&at)
    close(i[0]); close(o[1]); close(e[1])
    guard rc == 0 else { close(o[0]); close(e[0]); fail("cannot start \(argv[0]) (\(rc))") }

    var out = [UInt8](), err = [UInt8]()
    var fds = [pollfd(fd: o[0], events: Int16(POLLIN), revents: 0), pollfd(fd: e[0], events: Int16(POLLIN), revents: 0)]
    var chunk = [UInt8](repeating: 0, count: 65536)
    let deadline = Date().addingTimeInterval(TimeInterval(timeout))
    var timedOut = false
    while fds.contains(where: { $0.fd >= 0 }) {
        if Date() >= deadline { kill(pid, SIGKILL); timedOut = true; break }
        let r = poll(&fds, 2, 500)
        if r < 0 { if errno == EINTR { continue }; kill(pid, SIGKILL); break }
        for j in 0..<2 where fds[j].fd >= 0 && fds[j].revents != 0 {
            let n = read(fds[j].fd, &chunk, chunk.count)
            if n > 0 {
                if j == 0 { out += chunk[0..<n] } else { err += chunk[0..<n] }
                if out.count + err.count > 64 << 20 { kill(pid, SIGKILL) }
            } else if n == 0 || (errno != EINTR && errno != EAGAIN) {
                close(fds[j].fd); fds[j].fd = -1
            }
        }
    }
    for f in fds where f.fd >= 0 { close(f.fd) }
    chunk.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) }
    // Wait without reaping first, so the signal thread never kills a recycled pid.
    var info = siginfo_t()
    while waitid(P_PID, id_t(pid), &info, WEXITED | WNOWAIT) < 0 && errno == EINTR {}
    shared.locked { shared.child = 0 }
    var st: Int32 = 0
    while waitpid(pid, &st, 0) < 0 && errno == EINTR {}
    checkpoint()
    if timedOut { fail("\(argv[0]) took longer than \(timeout) s and was stopped") }
    let code = (st & 0x7f) == 0 ? (st >> 8) & 0xff : 128 + (st & 0x7f)
    return Ran(code: code, out: out, err: err)
}

/// Child output fit to show: known prompts dropped, at most 12 short lines, nothing at all if it holds a secret.
func shown(_ r: Ran, secrets: [Secret]) -> String {
    for s in secrets where contains(r.all, s.bytes) { return "(output withheld: it held secret bytes)" }
    let prompts = ["Enter keystore password:", "Re-enter new password:", "Enter Passphrase for keystore:"]
    var lines: [String] = []
    for raw in r.text.split(whereSeparator: { $0.isNewline }) {
        var l = String(raw)
        for p in prompts { l = l.replacingOccurrences(of: p, with: "") }
        l = l.trimmingCharacters(in: .whitespaces)
        if !l.isEmpty { lines.append(l.count > 200 ? String(l.prefix(200)) + "…" : l) }
    }
    return lines.prefix(12).map { "  | " + $0 }.joined(separator: "\n")
}

// MARK: - arguments

let verbs = ["make", "sign", "has", "cert", "rehearsal-scan"]
let allowed: [String: Set<String>] = [
    "make": ["--login", "--keychain", "--out"],
    "sign": ["--login", "--keychain", "--aab", "--cert"],
    "has": ["--login", "--keychain"],
    "cert": ["--login", "--keychain", "--cert"],
    "rehearsal-scan": ["--keychain", "--ready"],
]
func usage(_ why: String) -> Never {
    note(why)
    note("usage: make (--login | --keychain <file> [--out <dir>]) | sign --aab <file> (--login | --keychain <file> --cert <pem>)")
    note("       | has (--login | --keychain <file>) | cert (--login | --keychain <file> [--cert <pem>])")
    note("       | rehearsal-scan --keychain <file> [--ready <path>]")
    exit(2)
}
var argv = Array(CommandLine.arguments.dropFirst())
guard let verb = argv.first, verbs.contains(verb) else { usage("no verb, or an unknown one") }
argv.removeFirst()
var opts: [String: String] = [:]
var login = false
var ai = 0
while ai < argv.count {
    let a = argv[ai]
    guard allowed[verb]!.contains(a) else { usage("\(verb) does not take \(a)") }
    if a == "--login" {
        guard !login else { usage("--login given twice") }
        login = true
    } else {
        guard ai + 1 < argv.count, !argv[ai + 1].isEmpty else { usage("missing value for \(a)") }
        guard opts[a] == nil else { usage("\(a) given twice") }
        ai += 1
        opts[a] = argv[ai]
    }
    ai += 1
}
if verb == "has" || verb == "cert" { refuseCode = 2 }
// Fail closed: the target keychain is always named, never guessed.
guard login != (opts["--keychain"] != nil) else {
    refuse(login ? "give --login or --keychain <file>, not both" : "say --login or --keychain <file>; this tool never picks a keychain for you")
}
let rehearsal = !login
if rehearsal { SecKeychainSetUserInteractionAllowed(false) } // a scratch keychain never needs a dialog
if verb == "has" || verb == "cert" { SecKeychainSetUserInteractionAllowed(false) } // attributes only

let realHome: String = {
    guard let pw = getpwuid(getuid()), let d = pw.pointee.pw_dir else { fail("cannot find this account's home") }
    return realPath(String(cString: d)) ?? String(cString: d)
}()

// The repo this script sits in: <root>/tools/android-key.swift.
let repoRoot: String? = {
    guard let me = realPath(#filePath), me.hasSuffix("/tools/android-key.swift") else { return nil }
    let root = String(me.dropLast("/tools/android-key.swift".count))
    return exists(root + "/.git") ? root : nil
}()
func committedCI() -> String {
    guard let repoRoot else { fail("cannot find the repo around tools/android-key.swift") }
    return repoRoot + "/android/ci"
}

/// A path for writing in rehearsal: resolved, and outside every git work tree (and outside this repo).
func outsideRepos(_ p: String, _ what: String) -> String {
    guard let r = realPath(p) else { fail("\(what) does not exist: \(p)") }
    if let g = gitTree(r) { refuse("\(what) is inside the git work tree \(g); rehearsal writes nothing there") }
    if let repoRoot, r == repoRoot || r.hasPrefix(repoRoot + "/") { refuse("\(what) is inside this repo") }
    return r
}

// MARK: - keychain

func openKeychain(cannotTellIfLocked: Bool) -> (SecKeychain, String) {
    let path: String
    if login {
        guard let h = env["HOME"], realPath(h) == realHome else {
            refuse("--login needs HOME to be this account's home (\(realHome)); a scratch HOME is for --keychain")
        }
        path = realHome + "/Library/Keychains/login.keychain-db"
        guard isFile(path) else { fail("no login keychain at \(path)") }
    } else {
        let p = outsideRepos(opts["--keychain"]!, "--keychain")
        guard isFile(p) else { fail("--keychain is not a keychain file: \(p)") }
        for system in [realHome + "/Library/Keychains/", "/Library/Keychains/", "/System/Library/Keychains/", "/Network/Library/Keychains/"] {
            let s = realPath(system).map { $0 + "/" } ?? system
            if p.hasPrefix(s) { refuse("--keychain must be a scratch keychain file, not one under \(s)") }
        }
        // A hard link would pass the path checks: the file must have one link and not be the login keychain's inode.
        var mine = stat(), theirs = stat()
        guard stat(p, &mine) == 0, mine.st_nlink == 1 else { refuse("--keychain must be a scratch file with exactly one link") }
        if stat(realHome + "/Library/Keychains/login.keychain-db", &theirs) == 0, theirs.st_dev == mine.st_dev, theirs.st_ino == mine.st_ino {
            refuse("--keychain is the login keychain")
        }
        path = p
    }
    var kc: SecKeychain?
    guard SecKeychainOpen(path, &kc) == errSecSuccess, let kc else { fail("cannot open the keychain") }
    var status: SecKeychainStatus = 0
    let st = SecKeychainGetStatus(kc, &status)
    guard st == errSecSuccess else { fail("cannot read the keychain's status (\(st))") }
    if status & SecKeychainStatus(kSecUnlockStateStatus) == 0 {
        if cannotTellIfLocked { fail("the keychain is locked, so this cannot tell; unlock it first") }
        refuse("the keychain is locked; unlock it first (this tool never asks for its password)")
    }
    var len: UInt32 = 4096
    var buf = [CChar](repeating: 0, count: 4097)
    guard SecKeychainGetPath(kc, &len, &buf) == errSecSuccess, realPath(String(cString: buf)) == path else {
        fail("the keychain opened is not the file named")
    }
    return (kc, login ? "the login keychain" : path)
}

/// Attributes of every item for the service. Needs no permission and shows no dialog.
func items(_ kc: SecKeychain) -> [[String: Any]] {
    let q: [String: Any] = [
        k(kSecClass): kSecClassGenericPassword, k(kSecAttrService): service, k(kSecMatchSearchList): [kc],
        k(kSecMatchLimit): kSecMatchLimitAll, k(kSecReturnAttributes): true,
        k(kSecUseAuthenticationUI): kSecUseAuthenticationUIFail,
    ]
    var res: CFTypeRef?
    let st = SecItemCopyMatching(q as CFDictionary, &res)
    if st == errSecItemNotFound { return [] }
    guard st == errSecSuccess else { fail("keychain query failed (\(st))") }
    if let a = res as? [[String: Any]] { return a }
    if let d = res as? [String: Any] { return [d] }
    fail("unexpected keychain answer")
}
func fingerprintAttr(_ item: [String: Any]) -> String? {
    guard let c = item[k(kSecAttrComment)] as? String, c.hasPrefix(commentPrefix) else { return nil }
    let h = String(c.dropFirst(commentPrefix.count))
    return h.count == 64 && h.allSatisfy({ $0.isHexDigit && !$0.isUppercase }) ? h : nil
}

/// Who may read the one item's secret with no dialog: the apps on its decrypt access list, or every app when an entry
/// names no list. Reads the access list only, never the secret, and shows no dialog.
struct Trust {
    let apps: Int
    let everyApp: Bool
    var text: String { everyApp ? "every app" : "\(apps) app\(apps == 1 ? "" : "s")" }
    /// --login: no app at all, so every read asks. --keychain: its maker (the interpreter) is expected; every app is not.
    var asDesigned: Bool { login ? (!everyApp && apps == 0) : !everyApp }
    var why: String {
        "its access list trusts \(text), so any program \(everyApp ? "at all" : "run by \(apps == 1 ? "that app" : "those apps")") reads the key with no dialog"
            + (login ? " (an Always Allow does this). In Keychain Access open \(service), Access Control: remove every app, Save Changes" : "")
    }
}
func trust(_ kc: SecKeychain) -> Trust {
    let q: [String: Any] = [
        k(kSecClass): kSecClassGenericPassword, k(kSecAttrService): service, k(kSecMatchSearchList): [kc],
        k(kSecMatchLimit): kSecMatchLimitOne, k(kSecReturnRef): true, k(kSecUseAuthenticationUI): kSecUseAuthenticationUIFail,
    ]
    var res: CFTypeRef?
    let st = SecItemCopyMatching(q as CFDictionary, &res)
    guard st == errSecSuccess, let res, CFGetTypeID(res) == SecKeychainItemGetTypeID() else { fail("cannot find the item to read its access list (\(st))") }
    var acc: SecAccess?
    let sa = SecKeychainItemCopyAccess(res as! SecKeychainItem, &acc)
    guard sa == errSecSuccess, let acc else { fail("cannot read the item's access list (\(sa))") }
    guard let list = SecAccessCopyMatchingACLList(acc, kSecACLAuthorizationDecrypt), CFArrayGetCount(list) > 0 else {
        fail("the item's access list has no decrypt entry, so who may read it cannot be told")
    }
    var apps = 0, every = false
    for i in 0..<CFArrayGetCount(list) {
        let acl = unsafeBitCast(CFArrayGetValueAtIndex(list, i), to: SecACL.self)
        var trusted: CFArray?
        var desc: CFString?
        var prompt = SecKeychainPromptSelector()
        guard SecACLCopyContents(acl, &trusted, &desc, &prompt) == errSecSuccess else { fail("cannot read an entry of the item's access list") }
        if let trusted { apps += CFArrayGetCount(trusted) } else { every = true }
    }
    return Trust(apps: apps, everyApp: every)
}

/// Reads the secret in this process. With --login this raises the macOS dialog.
func readItem(_ kc: SecKeychain) -> Secret {
    var q: [String: Any] = [
        k(kSecClass): kSecClassGenericPassword, k(kSecAttrService): service, k(kSecAttrAccount): account,
        k(kSecMatchSearchList): [kc], k(kSecMatchLimit): kSecMatchLimitOne, k(kSecReturnData): true,
    ]
    if rehearsal { q[k(kSecUseAuthenticationUI)] = kSecUseAuthenticationUIFail }
    var res: CFTypeRef?
    let st = SecItemCopyMatching(q as CFDictionary, &res)
    if [errSecUserCanceled, errSecAuthFailed, errSecInteractionNotAllowed].contains(st) {
        refuse("the Keychain read was not allowed (\(st))")
    }
    guard st == errSecSuccess, let res, CFGetTypeID(res) == CFDataGetTypeID() else { fail("cannot read the key (\(st))") }
    let d = res as! CFData
    let n = CFDataGetLength(d)
    guard n > 0, n < 1 << 20, let p = CFDataGetBytePtr(d) else { fail("the key item has an unexpected size") }
    let s = Secret(n)
    memcpy(s.base, p, n)
    _ = memset_s(UnsafeMutableRawPointer(mutating: p), n, 0, n) // best effort: our copy of the Keychain's answer
    return s
}

// The item's data: magic, "password <64 hex>\n", "cert <n>\n" + PEM, "p12 <n>\n" + p12.
func pack(password pw: Secret, pem: [UInt8], p12: Secret) -> Secret {
    let h1 = magic + Array("password ".utf8)
    let h2 = Array("\ncert \(pem.count)\n".utf8)
    let h3 = Array("p12 \(p12.count)\n".utf8)
    let c = Secret(h1.count + pw.count + h2.count + pem.count + h3.count + p12.count)
    var off = 0
    func put(_ b: UnsafeRawBufferPointer) { memcpy(c.base + off, b.baseAddress!, b.count); off += b.count }
    h1.withUnsafeBytes(put); put(pw.bytes); h2.withUnsafeBytes(put); pem.withUnsafeBytes(put); h3.withUnsafeBytes(put); put(p12.bytes)
    return c
}
struct Unpacked { let password: Secret; let pem: [UInt8]; let p12: Secret }
func unpack(_ c: Secret) -> Unpacked? {
    let b = c.bytes
    var off = 0
    func take(_ lit: [UInt8]) -> Bool {
        guard off + lit.count <= b.count, b[off..<(off + lit.count)].elementsEqual(lit) else { return false }
        off += lit.count
        return true
    }
    func number() -> Int? {
        var n = 0, digits = 0
        while off < b.count, b[off] >= 0x30, b[off] <= 0x39, digits < 8 { n = n * 10 + Int(b[off] - 0x30); off += 1; digits += 1 }
        return digits > 0 && take([0x0a]) ? n : nil
    }
    guard take(magic), take(Array("password ".utf8)), off + 65 <= b.count, b[off + 64] == 0x0a,
          b[off..<(off + 64)].allSatisfy({ ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x61 && $0 <= 0x66) }) else { return nil }
    let pw = Secret(64)
    memcpy(pw.base, c.base + off, 64)
    off += 65
    guard take(Array("cert ".utf8)), let pn = number(), pn > 0, off + pn <= b.count else { return nil }
    let pem = [UInt8](b[off..<(off + pn)])
    off += pn
    guard take(Array("p12 ".utf8)), let kn = number(), kn > 0, off + kn == b.count else { return nil }
    let p12 = Secret(kn)
    memcpy(p12.base, c.base + off, kn)
    return Unpacked(password: pw, pem: pem, p12: p12)
}

// MARK: - java tools and temp folder

func javaTools() -> (keytool: String, jarsigner: String) {
    var jh = env["JAVA_HOME"] ?? ""
    if jh.isEmpty {
        let r = run(["/usr/libexec/java_home", "-v", "21"])
        if r.code == 0 {
            jh = String(decoding: r.out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        } else {
            for candidate in [
                "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home",
                "/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home",
            ] where isFile(candidate + "/bin/keytool") {
                jh = candidate
                break
            }
        }
        guard !jh.isEmpty else { fail("no JDK 21 found; set JAVA_HOME") }
    }
    guard jh.hasPrefix("/"), let home = realPath(jh) else { fail("JAVA_HOME is not an absolute path to a JDK") }
    guard let line = textLines(readFile(home + "/release") ?? []).first(where: { $0.hasPrefix("JAVA_VERSION=") }),
          let major = Int(line.dropFirst("JAVA_VERSION=\"".count).prefix(while: { $0.isNumber })), major >= 21 else {
        fail("JAVA_HOME must be JDK 21 or later (its stdin password reading is what this tool relies on)")
    }
    let kt = home + "/bin/keytool", js = home + "/bin/jarsigner"
    guard access(kt, X_OK) == 0, access(js, X_OK) == 0 else { fail("no keytool or jarsigner in \(home)/bin") }
    return (kt, js)
}

func tempBase() -> String {
    var t = env["TMPDIR"] ?? ""
    if t.isEmpty || !t.hasPrefix("/") {
        var buf = [CChar](repeating: 0, count: Int(PATH_MAX))
        guard confstr(_CS_DARWIN_USER_TEMP_DIR, &buf, buf.count) > 0 else { fail("no temp folder") }
        t = String(cString: buf)
    }
    guard let r = realPath(t), isDir(r) else { fail("the temp folder does not exist: \(t)") }
    if let g = gitTree(r) { refuse("TMPDIR is inside the git work tree \(g); the p12 never goes there") }
    return r
}

/// A fresh 0700 folder for the p12, removed by every exit path.
func makeTemp(_ base: String) -> String {
    var tmpl = Array((base + "/" + tempPrefix + "XXXXXX").utf8CString)
    guard mkdtemp(&tmpl) != nil else { fail("cannot make a temp folder") }
    let dir = String(cString: tmpl)
    shared.locked { shared.tempDir = dir }
    guard chmod(dir, 0o700) == 0 else { fail("cannot set the temp folder to 0700") }
    return dir
}

/// Exclusive lock for make and sign: beside the scratch keychain, or in this account's temp folder for --login.
var lockFd: Int32 = -1
func takeLock(_ keychainPath: String) {
    var path = keychainPath + ".android-key.lock"
    if login {
        var buf = [CChar](repeating: 0, count: Int(PATH_MAX))
        guard confstr(_CS_DARWIN_USER_TEMP_DIR, &buf, buf.count) > 0 else { fail("no temp folder for the lock") }
        path = String(cString: buf) + "mythseal-android-key.lock"
    }
    lockFd = open(path, O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC, 0o600)
    guard lockFd >= 0 else { fail("cannot open the lock file") }
    guard flock(lockFd, LOCK_EX | LOCK_NB) == 0 else { refuse("another android-key make or sign is running") }
}

func exportPem(_ keytool: String, _ p12: String, _ pw: Secret) -> [UInt8] {
    let r = run([keytool] + jvm + ["-exportcert", "-rfc", "-storetype", "PKCS12", "-keystore", p12, "-alias", alias]) { writeLine($0, pw) }
    guard r.code == 0, !contains(r.all, pw.bytes), pemToDer(r.out) != nil else {
        fail("keytool -exportcert failed (exit \(r.code))\n" + shown(r, secrets: [pw]))
    }
    return r.out
}

struct Facts {
    var owner = ""
    var until: Date? = nil
    var sha = ""
    var sigalg = ""
    var keyalg = ""
}
/// Public facts of a certificate, from keytool -printcert with the PEM on stdin.
func facts(_ keytool: String, _ pem: [UInt8]) -> Facts {
    let r = run([keytool] + jvm + ["-printcert"]) { writeAll($0, pem) }
    guard r.code == 0 else { fail("keytool -printcert failed (exit \(r.code))") }
    var f = Facts()
    let df = DateFormatter()
    df.locale = Locale(identifier: "en_US_POSIX")
    df.dateFormat = "EEE MMM dd HH:mm:ss zzz yyyy"
    for raw in textLines(r.out) {
        let l = raw.trimmingCharacters(in: .whitespaces)
        if l.hasPrefix("Owner: ") { f.owner = String(l.dropFirst(7)) }
        if l.hasPrefix("SHA256: ") { f.sha = normHex(String(l.dropFirst(8))) }
        if l.hasPrefix("Signature algorithm name: ") { f.sigalg = String(l.dropFirst(26)) }
        if l.hasPrefix("Subject Public Key Algorithm: ") { f.keyalg = String(l.dropFirst(30)) }
        if l.hasPrefix("Valid from: "), let u = l.range(of: " until: ") { f.until = df.date(from: String(l[u.upperBound...])) }
    }
    return f
}

// MARK: - public files (the same code for --out in rehearsal and android/ci with --login)

func publicPaths(_ dir: String) -> (pem: String, identity: String) { (dir + "/upload_certificate.pem", dir + "/identity.txt") }
func checkPublic(_ dir: String) {
    guard isDir(dir) else { refuse("no folder \(dir)") }
    let (pem, id) = publicPaths(dir)
    if exists(pem) { refuse("\(pem) already exists; this tool never replaces a certificate") }
    if exists(id) {
        guard let b = readFile(id) else { fail("cannot read \(id)") }
        if textLines(b).contains(where: { $0.hasPrefix("upload-cert-sha256") }) {
            refuse("\(id) already names an upload certificate")
        }
    }
}
func writePublic(_ dir: String, pem: [UInt8], sha: String) -> [String] {
    let (pemPath, idPath) = publicPaths(dir)
    guard writeNew(pemPath, pem, mode: 0o644) else { fail("cannot write \(pemPath)") }
    shared.locked { shared.rollbacks.append { unlink(pemPath) == 0 ? nil : "could not remove \(pemPath)" } }
    let before = exists(idPath) ? readFile(idPath) : nil
    if exists(idPath) && before == nil { fail("cannot read \(idPath)") }
    var text = before ?? Array("# Android release identity: public values only. See README.md in this folder.\n".utf8)
    if let last = text.last, last != 0x0a { text.append(0x0a) }
    text += Array("upload-cert-sha256 \(sha)\n".utf8)
    let tmp = dir + "/.identity.txt.android-key-\(getpid())"
    guard writeNew(tmp, text, mode: 0o644), rename(tmp, idPath) == 0 else { unlink(tmp); fail("cannot write \(idPath)") }
    shared.locked {
        shared.rollbacks.append {
            if let before {
                return writeNew(tmp, before, mode: 0o644) && rename(tmp, idPath) == 0 ? nil : "restore \(idPath) by hand: remove its upload-cert-sha256 line"
            }
            return unlink(idPath) == 0 ? nil : "could not remove \(idPath)"
        }
    }
    return [pemPath, idPath]
}

// MARK: - AAB

/// Entry names of a zip, from /usr/bin/unzip -Z1. Names are never printed.
func entries(_ aab: String) -> [String] {
    let r = run(["/usr/bin/unzip", "-Z1", aab])
    guard r.code == 0 else { refuse("\(aab) is not a readable zip (unzip exit \(r.code))") }
    return textLines(r.out).filter { !$0.isEmpty }
}
func checkUnsigned(_ aab: String) {
    let names = entries(aab)
    guard names.contains("BundleConfig.pb"), names.contains("base/manifest/AndroidManifest.xml") else {
        refuse("\(aab) does not look like an app bundle (no BundleConfig.pb or base/manifest/AndroidManifest.xml)")
    }
    let signed = names.filter { n in
        let u = n.uppercased()
        guard u.hasPrefix("META-INF/") else { return false }
        let leaf = String(u.dropFirst(9))
        return !leaf.contains("/") && (leaf.hasPrefix("SIG-") || [".SF", ".RSA", ".EC", ".DSA"].contains(where: { leaf.hasSuffix($0) }))
    }
    if !signed.isEmpty { refuse("\(aab) already carries a JAR signature (\(signed.count) META-INF signature files); sign only a fresh unsigned bundle") }
}

/// Checks a signed AAB with no secret: jarsigner -verify -strict and keytool -printcert -jarfile.
func verify(_ aab: String, _ tools: (keytool: String, jarsigner: String), expected: String) -> Bool {
    var ok = true
    let v = run([tools.jarsigner] + jvm + ["-verify", "-strict", "-verbose", "-certs", aab])
    let lines = textLines(v.all).map { $0.trimmingCharacters(in: .whitespaces) }
    let verified = lines.contains { $0.hasPrefix("jar verified") }
    let signers = lines.filter { $0.hasPrefix("- Signed by ") }.count
    let digests = Set(lines.filter { $0.hasPrefix("Digest algorithm: ") }.map { String($0.dropFirst(18)) })
    let sigalgs = Set(lines.filter { $0.hasPrefix("Signature algorithm: ") }.map { String($0.dropFirst(21)) })
    // jarsigner's closing notes: an upload key is always self-signed with an unvalidated chain (exit bit 4), and has
    // no timestamp. Anything else (expired, not yet valid, weak algorithm, unsigned entries) fails.
    var unknown = 0
    if let at = lines.lastIndex(where: { $0.hasPrefix("jar verified") }) {
        for l in lines[(at + 1)...] where !l.isEmpty && l != "Error:" && l != "Warning:" {
            let known = l.hasPrefix("This jar contains entries whose certificate chain is invalid. Reason: PKIX path building failed")
                || l == "This jar contains entries whose signer certificate is self-signed."
                || l == "The signer's certificate is self-signed."
                || l.hasPrefix("This jar contains signatures that do not include a timestamp.")
                || (l.hasPrefix("The signer certificate will expire on ") && String(l.dropFirst(38).prefix(10)) > playFloor)
            if !known { unknown += 1 }
        }
    }
    let exitOK = v.code == 0 || v.code == 4
    say("verify jarsigner -verify -strict exit \(v.code) (4 = self-signed, chain not validated: expected for an upload key)")
    say("verify jar-verified \(verified ? "yes" : "no"), signers \(signers), other warnings \(unknown)")
    say("verify digest \(digests.sorted().joined(separator: ",")), signature \(sigalgs.sorted().joined(separator: ","))")
    if !(exitOK && verified && signers == 1 && unknown == 0 && digests == ["SHA-256"] && sigalgs == ["SHA256withRSA, 4096-bit key"]) { ok = false }

    let p = run([tools.keytool] + jvm + ["-printcert", "-jarfile", aab])
    let pl = textLines(p.out).map { $0.trimmingCharacters(in: .whitespaces) }
    let shas = pl.filter { $0.hasPrefix("SHA256: ") }.map { normHex(String($0.dropFirst(8))) }
    let signerCount = pl.filter { $0.hasPrefix("Signer #") }.count
    let rehearsalSubject = pl.contains { $0.hasPrefix("Owner: ") && $0.contains("REHEARSAL") }
    if p.code != 0 || shas.count != 1 || signerCount != 1 { ok = false; say("signer-sha256 unreadable (\(signerCount) signers, \(shas.count) certificates)") }
    for s in shas { say("signer-sha256 \(s)") }
    let match = shas == [expected]
    say("signer \(match ? "match" : "MISMATCH") with the expected certificate")
    say("signer subject-rehearsal \(rehearsalSubject ? "yes" : "no")")
    if !match || rehearsalSubject != rehearsal { ok = false }
    return ok
}

// MARK: - verbs

func doMake() {
    var outDir: String?
    if login {
        outDir = committedCI()
    } else if let o = opts["--out"] {
        outDir = outsideRepos(o, "--out")
    }
    if let outDir { checkPublic(outDir) }
    let tools = javaTools()
    let base = tempBase()
    let (kc, where_) = openKeychain(cannotTellIfLocked: false)
    takeLock(opts["--keychain"].flatMap(realPath) ?? "")
    if !items(kc).isEmpty { refuse("an item for \(service) already exists in \(where_); this tool never overwrites a key") }
    if let outDir { checkPublic(outDir) }

    shared.locked { shared.busy = true }
    let dn = login ? loginDN : rehearsalDN
    let raw = Secret(32)
    guard SecRandomCopyBytes(kSecRandomDefault, 32, raw.base) == errSecSuccess else { fail("no random bytes") }
    let pw = Secret(64)
    let digits = Array("0123456789abcdef".utf8)
    for j in 0..<32 {
        let b = raw.bytes[j]
        pw.base.storeBytes(of: digits[Int(b >> 4)], toByteOffset: 2 * j, as: UInt8.self)
        pw.base.storeBytes(of: digits[Int(b & 15)], toByteOffset: 2 * j + 1, as: UInt8.self)
    }
    raw.wipe()

    let dir = makeTemp(base)
    let p12Path = dir + "/upload.p12"
    shared.locked { shared.tempFiles.append(p12Path) }
    say("making an RSA 4096 key (this takes a few seconds)")
    let g = run([tools.keytool] + jvm + ["-genkeypair", "-storetype", "PKCS12", "-keystore", p12Path, "-alias", alias,
                                         "-keyalg", "RSA", "-keysize", "4096", "-sigalg", "SHA256withRSA",
                                         "-validity", String(validityDays), "-dname", dn]) { writeLine($0, pw) && writeLine($0, pw) }
    guard g.code == 0 else { fail("keytool -genkeypair failed (exit \(g.code))\n" + shown(g, secrets: [pw])) }
    let pem = exportPem(tools.keytool, p12Path, pw)
    guard let p12Bytes = readFile(p12Path), !p12Bytes.isEmpty else { fail("cannot read the new keystore") }
    let p12 = Secret(p12Bytes.count)
    var pb = p12Bytes
    pb.withUnsafeMutableBytes { memcpy(p12.base, $0.baseAddress!, $0.count); _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) }
    removeTemp()

    guard let der = pemToDer(pem) else { fail("keytool gave an unreadable certificate") }
    let sha = sha256(der)
    let f = facts(tools.keytool, pem)
    let floor = ISO8601DateFormatter().date(from: playFloor + "T00:00:00Z")!
    let soonest = Date().addingTimeInterval(Double(validityDays - 2) * 86400)
    guard f.owner == dn, f.sha == sha, f.sigalg == "SHA256withRSA", f.keyalg == "4096-bit RSA key",
          let until = f.until, until > floor, until >= soonest else {
        fail("the new certificate is not what was asked for (subject, SHA-256, algorithm, key size or validity)")
    }
    guard contains(der, rehearsalMark) == rehearsal else { fail("REHEARSAL must be in a rehearsal subject and only there") }
    checkpoint()

    // One item: the password, the certificate and the p12. --login trusts no app; a scratch keychain trusts its maker.
    let blob = pack(password: pw, pem: pem, p12: p12)
    var acc: SecAccess?
    let trusted: CFArray? = login ? ([] as CFArray) : nil
    guard SecAccessCreate(service as CFString, trusted, &acc) == errSecSuccess, let acc else { fail("cannot make the access list") }
    var data = Data(bytes: blob.base, count: blob.count)
    let add: [String: Any] = [
        k(kSecClass): kSecClassGenericPassword, k(kSecAttrService): service, k(kSecAttrAccount): account,
        k(kSecAttrLabel): service, k(kSecAttrDescription): "Android upload key (PKCS12 and its password)",
        k(kSecAttrComment): commentPrefix + sha, k(kSecValueData): data, k(kSecAttrAccess): acc,
        k(kSecUseKeychain): kc, k(kSecReturnRef): true,
    ]
    var ref: CFTypeRef?
    let st = SecItemAdd(add as CFDictionary, &ref)
    data.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) }
    guard st == errSecSuccess else { fail("keychain write failed (\(st)); nothing was stored") }
    if let ref, CFGetTypeID(ref) == SecKeychainItemGetTypeID() {
        let item = ref as! SecKeychainItem
        shared.locked {
            shared.rollbacks.append {
                SecKeychainItemDelete(item) == errSecSuccess ? nil : "the new item \(service) could not be removed; delete it by hand in Keychain Access"
            }
        }
    } else {
        shared.locked { shared.rollbacks.append { "the new item \(service) was stored but cannot be undone here; delete it by hand in Keychain Access" } }
    }
    let now = items(kc)
    guard now.count == 1, fingerprintAttr(now[0]) == sha else { fail("the stored item does not read back as written") }
    let made = trust(kc)
    guard made.asDesigned else { fail("the stored item's access list trusts \(made.text), not what was asked for") }
    if rehearsal {
        let back = readItem(kc)
        guard back.count == blob.count, memcmp(back.base, blob.base, blob.count) == 0 else { fail("the stored item does not read back as written") }
        back.wipe()
    }
    blob.wipe()
    var wrote: [String] = []
    if let outDir { wrote = writePublic(outDir, pem: pem, sha: sha) }
    checkpoint()
    shared.locked { shared.rollbacks = []; shared.busy = false } // done: nothing more to undo

    say("made \(service) in \(where_)")
    say("subject \(dn)")
    say("valid-until \(ISO8601DateFormatter().string(from: f.until!).prefix(10)) (RSA 4096, SHA256withRSA)")
    say(commentPrefix + sha)
    say("play-console-sha256 \(colons(sha))")
    for w in wrote { say("wrote \(w)") }
    if login { say("next: commit android/ci/upload_certificate.pem and identity.txt (public); the key stays in the Keychain") }
    end(0)
}

func doSign() {
    guard let aabArg = opts["--aab"] else { usage("sign needs --aab <file>") }
    guard let aab = realPath(aabArg), isFile(aab) else { fail("no file at \(aabArg)") }
    if rehearsal { _ = outsideRepos(aab, "--aab") }
    let certPath: String
    if login {
        certPath = publicPaths(committedCI()).pem
    } else {
        guard let c = opts["--cert"] else { refuse("--keychain needs --cert <pem>: the certificate the key must match") }
        certPath = c
    }
    guard let expectedPem = readFile(certPath), let der = pemToDer(expectedPem) else {
        refuse("no readable certificate at \(certPath)\(login ? " (make --login writes it)" : "")")
    }
    if contains(der, rehearsalMark) != rehearsal {
        refuse(login ? "the committed certificate is a REHEARSAL one" : "a rehearsal signs only with a REHEARSAL certificate")
    }
    let expected = sha256(der)
    checkUnsigned(aab)
    let tools = javaTools()
    let base = tempBase()
    let (kc, where_) = openKeychain(cannotTellIfLocked: false)
    takeLock(opts["--keychain"].flatMap(realPath) ?? "")
    let its = items(kc)
    if its.isEmpty { refuse("no \(service) item in \(where_)") }
    if its.count > 1 { refuse("\(its.count) \(service) items in \(where_); expected one") }
    guard fingerprintAttr(its[0]) == expected else { refuse("the key in \(where_) is not the one \(certPath) names") }
    let before = trust(kc)
    guard before.asDesigned else { refuse("the key in \(where_) is exposed: \(before.why)") }

    say(login ? "reading the key: macOS will ask. Click Allow (this run only), never Always Allow" : "reading the key")
    let blob = readItem(kc)
    // The dialog can change the access list: Always Allow adds the interpreter. Then nothing is signed.
    let after = trust(kc)
    guard after.asDesigned else { end(2, "the dialog left the key exposed: \(after.why). Nothing was signed; fix that, then sign again") }
    guard let u = unpack(blob) else { fail("the key item is not in the expected format") }
    blob.wipe()
    guard u.pem == expectedPem else { refuse("the certificate stored with the key differs from \(certPath)") }
    checkUnsigned(aab) // again: the bundle may have changed while the dialog was open

    shared.locked { shared.busy = true }
    let dir = makeTemp(base)
    let p12Path = dir + "/upload.p12"
    shared.locked { shared.tempFiles.append(p12Path) }
    guard writeNew(p12Path, u.p12.base, u.p12.count, mode: 0o600) else { fail("cannot write the temp keystore") }
    let fromKey = exportPem(tools.keytool, p12Path, u.password)
    guard fromKey == expectedPem else { refuse("the key's own certificate differs from \(certPath) (byte for byte)") }
    var aabStat = stat()
    guard stat(aab, &aabStat) == 0 else { fail("cannot stat \(aab)") }
    let s = run([tools.jarsigner] + jvm + ["-keystore", p12Path, "-storetype", "PKCS12", "-sigalg", "SHA256withRSA",
                                           "-digestalg", "SHA-256", aab, alias]) { writeLine($0, u.password) }
    removeTemp()
    let signedOK = s.code == 0 && String(decoding: s.out, as: UTF8.self).contains("jar signed.")
    let shownText = shown(s, secrets: [u.password, u.p12])
    u.password.wipe()
    u.p12.wipe()
    shared.locked { shared.busy = false }
    guard signedOK else { fail("jarsigner failed (exit \(s.code))\n" + shownText) }
    _ = chmod(aab, aabStat.st_mode & 0o777) // jarsigner rewrote the file under this process's 077 umask
    say("signed \(aab) with \(where_) (SHA256withRSA, SHA-256)")
    let ok = verify(aab, tools, expected: expected)
    end(ok ? 0 : 2, ok ? nil : "the signed bundle did not verify as expected; do not upload it")
}

func doHas() {
    let (kc, where_) = openKeychain(cannotTellIfLocked: true)
    let n = items(kc).count
    say(n == 0 ? "\(service) absent in \(where_)" : "\(service) present in \(where_)\(n > 1 ? " (\(n) items: sign will refuse)" : "")")
    if n == 0 { end(1) }
    if n > 1 { end(2, "more than one item, so which key is meant cannot be told") }
    let t = trust(kc)
    say("access-list trusts \(t.text)")
    end(t.asDesigned ? 0 : 2, t.asDesigned ? nil : "present, but exposed: \(t.why)")
}

func doCert() {
    var pemPath = opts["--cert"]
    if login { pemPath = publicPaths(committedCI()).pem }
    let (kc, where_) = openKeychain(cannotTellIfLocked: true)
    let its = items(kc)
    let attr = its.count == 1 ? fingerprintAttr(its[0]) : nil
    if its.count > 1 { say("\(its.count) \(service) items in \(where_)") }
    var fromPem: String?
    if let pemPath, let b = readFile(pemPath), let der = pemToDer(b) { fromPem = sha256(der) }
    if let pemPath, fromPem == nil, exists(pemPath) { fail("\(pemPath) is not a single PEM certificate") }
    if let attr { say("\(commentPrefix)\(attr) (from the item's attributes in \(where_); the secret was not read)") }
    if let fromPem { say("\(commentPrefix)\(fromPem) (from \(pemPath!))") }
    if let h = attr ?? fromPem { say("play-console-sha256 \(colons(h))") }
    // 0 only for one item, matched to the PEM when one is named, held as designed (header)
    if its.isEmpty { end(1, "no \(service) item in \(where_)" + (fromPem != nil ? "; the fingerprint above is only the PEM's" : "")) }
    if its.count > 1 { end(2, "more than one item, so which key is meant cannot be told") }
    guard let attr else { end(2, "the item's comment holds no fingerprint, so it cannot be matched") }
    if let fromPem, attr != fromPem { end(2, "MISMATCH: the item and the certificate name different keys") }
    if let pemPath, fromPem == nil { end(2, "the item is there but \(pemPath) is not, so the two cannot be matched") }
    if fromPem != nil { say("item and certificate match") }
    let t = trust(kc)
    say("access-list trusts \(t.text)")
    end(t.asDesigned ? 0 : 2, t.asDesigned ? nil : "exposed: \(t.why)")
}

/// Rehearsal only: is any secret byte in what was sampled? Reads stdin to the end, then the scratch key.
func doScan() {
    let (kc, _) = openKeychain(cannotTellIfLocked: true)
    if let r = opts["--ready"] {
        let p = outsideRepos(parent(r), "--ready") + "/" + (r as NSString).lastPathComponent
        guard writeNew(p, [UInt8](), mode: 0o600) else { fail("cannot create \(p)") }
    }
    var lines = Set<Data>()
    var total = 0, overflow = false
    var pending = [UInt8]()
    var chunk = [UInt8](repeating: 0, count: 1 << 16)
    func keep(_ l: ArraySlice<UInt8>) {
        guard !l.isEmpty, !overflow else { return }
        let d = Data(l)
        if lines.insert(d).inserted { total += d.count; if total > 512 << 20 { overflow = true } }
    }
    while true {
        let n = read(0, &chunk, chunk.count)
        if n < 0 { if errno == EINTR { continue }; fail("cannot read stdin") }
        if n == 0 { break }
        pending += chunk[0..<n]
        var start = 0
        while let nl = pending[start...].firstIndex(of: 0x0a) { keep(pending[start..<nl]); start = nl + 1 }
        pending.removeFirst(start)
    }
    keep(pending[...])
    if overflow { fail("more than 512 MB of distinct sample lines; cannot tell") }

    let its = items(kc)
    guard its.count == 1 else { fail("expected one \(service) item, found \(its.count)") }
    let blob = readItem(kc)
    guard let u = unpack(blob), let der = pemToDer(u.pem), contains(der, rehearsalMark) else {
        refuse("rehearsal-scan reads only a REHEARSAL key")
    }
    blob.wipe()
    // Needles: every 16-character window of the password (both cases), and hex, base64 and raw forms of p12 bytes
    // from the start and the middle (base64 aligned to the whole file's encoding).
    var pwNeedles: [[UInt8]] = []
    let pwb = [UInt8](u.password.bytes)
    for j in 0...(pwb.count - 16) {
        let w = Array(pwb[j..<(j + 16)])
        pwNeedles.append(w)
        pwNeedles.append(w.map { ($0 >= 0x61 && $0 <= 0x66) ? $0 - 32 : $0 })
    }
    let p12b = [UInt8](u.p12.bytes)
    let mid = (p12b.count / 2) / 3 * 3
    var p12Needles: [[UInt8]] = []
    for start in [0, mid] where start + 48 <= p12b.count {
        let c = Array(p12b[start..<(start + 48)])
        p12Needles.append(Array(hex(c).utf8))
        p12Needles.append(Array(hex(c).uppercased().utf8))
        p12Needles.append(Array(Data(c).base64EncodedString().utf8))
        if start > 0 { p12Needles.append(c) }
    }
    // Self-test, or "absent" would mean nothing: the needles must find whole-form leaks built here in memory (the
    // password on a command line and in capitals, the whole p12 as hex, HEX and base64) and miss a random string.
    let pwHits: ([UInt8]) -> Bool = { l in pwNeedles.contains(where: { contains(l, $0) }) }
    let p12Hits: ([UInt8]) -> Bool = { l in p12Needles.contains(where: { contains(l, $0) }) }
    var probes: [([UInt8], Bool, Bool)] = [
        (Array("jarsigner -storepass ".utf8) + pwb + Array(" x".utf8), true, false),
        (Array("PASS=".utf8) + pwb.map { ($0 >= 0x61 && $0 <= 0x66) ? $0 - 32 : $0 }, true, false),
        (Array("k=".utf8) + Array(hex(p12b).utf8), false, true),
        (Array(hex(p12b).uppercased().utf8), false, true),
        (Array("b=".utf8) + Array(Data(p12b).base64EncodedString().utf8), false, true),
    ]
    var randomBytes = [UInt8](repeating: 0, count: 32)
    _ = SecRandomCopyBytes(kSecRandomDefault, 32, &randomBytes)
    probes.append((Array(hex(randomBytes).utf8), false, false))
    let selfTest = probes.allSatisfy { pwHits($0.0) == $0.1 && p12Hits($0.0) == $0.2 }
    for i in probes.indices { probes[i].0.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) } }

    var pwHit = false, p12Hit = false, jarsignerSeen = 0, keytoolSeen = 0, envSeen = 0
    var dirs = Set<String>()
    let jm = Array("jarsigner".utf8), km = Array("keytool".utf8), tm = Array(tempPrefix.utf8), em = Array(childMark.utf8)
    for d in lines {
        let l = [UInt8](d)
        if !pwHit && pwNeedles.contains(where: { contains(l, $0) }) { pwHit = true }
        if !p12Hit && p12Needles.contains(where: { contains(l, $0) }) { p12Hit = true }
        let temp = contains(l, tm)
        if temp && contains(l, jm) { jarsignerSeen += 1 }
        if temp && contains(l, km) { keytoolSeen += 1 }
        if contains(l, em) { envSeen += 1 }
        if temp {
            for word in String(decoding: l, as: UTF8.self).split(separator: " ") where word.contains(tempPrefix) {
                if let r = word.range(of: tempPrefix) {
                    let tail = word[r.upperBound...].prefix(6)
                    if tail.count == 6 { dirs.insert(String(word[..<r.upperBound]) + tail) }
                }
            }
        }
    }
    for i in pwNeedles.indices { pwNeedles[i].withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) } }
    var a = pwb, b = p12b
    a.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) }
    b.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) }
    say("scan self-test \(selfTest ? "ok" : "FAILED")")
    say("scan lines \(lines.count)")
    say("scan password \(pwHit ? "PRESENT" : "absent")")
    say("scan p12 \(p12Hit ? "PRESENT" : "absent")")
    if !selfTest { end(2, "the scanner's self-test failed, so absent means nothing") }
    say("scan keytool-seen \(keytoolSeen)")
    say("scan jarsigner-seen \(jarsignerSeen)")
    say("scan child-env-seen \(envSeen)")
    for d in dirs.sorted() { say("scan temp-dir \(d)") }
    end(pwHit || p12Hit ? 1 : 0)
}

switch verb {
case "make": doMake()
case "sign": doSign()
case "has": doHas()
case "cert": doCert()
default: doScan()
}
