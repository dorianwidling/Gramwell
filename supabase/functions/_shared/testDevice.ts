// Google Play tests every build we upload (the "pre-launch report"): robots install Gramwell on Google's
// emulators and test phones, tap through onboarding and even create accounts with made-up Gmail addresses
// (kristyboone.82695@gmail.com) or test@example.com. Those aren't people, so they must not land in the
// analytics dashboard or in GoHighLevel.
//
// How we spot them:
//  - Google's emulators say so in the browser user agent ("sdk_gphone64_arm64", "Android SDK built for x86").
//  - On Firebase Test Lab's real phones, the Android app adds "GramwellTestLab" to its user agent
//    (MainActivity reads the `firebase.test.lab` system setting Google sets on those phones).
//  - example.com / example.org / example.net addresses can never receive email.

const TEST_UA = /GramwellTestLab|sdk_gphone|Android SDK built for|\bgeneric_(x86|arm)|\branchu\b|\bgoldfish\b|Emulator/i
const TEST_EMAIL = /@example\.(com|org|net)$/i

export function isTestRequest(req: Request): boolean {
  return TEST_UA.test(req.headers.get('user-agent') ?? '')
}

export function isTestEmail(email: string | null | undefined): boolean {
  return !!email && TEST_EMAIL.test(email.trim())
}
