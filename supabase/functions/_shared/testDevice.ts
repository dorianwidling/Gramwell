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

// Link-preview fetchers and crawlers that run the page's scripts, and automated browsers (our own screenshot runs).
const BOT_UA = /HeadlessChrome|facebookexternalhit|meta-external|Googlebot|Google-InspectionTool|bingbot|Applebot|Bytespider|GPTBot|ClaudeBot|crawler|spider/i

export function isBotRequest(req: Request): boolean {
  return BOT_UA.test(req.headers.get('user-agent') ?? '')
}

/** The kind of device and in-app browser, the same words the short links use (record_link_click). */
export function deviceOf(req: Request): { device: string; in_app: string | null } {
  const ua = req.headers.get('user-agent') ?? ''
  return {
    device: /iphone|ipad|ipod/i.test(ua) ? 'ios' : /android/i.test(ua) ? 'android' : /windows|macintosh|x11|cros/i.test(ua) ? 'desktop' : 'other',
    in_app: /instagram/i.test(ua)
      ? 'instagram'
      : /barcelona/i.test(ua)
        ? 'threads'
        : /fban|fbav|fb_iab/i.test(ua)
          ? 'facebook'
          : /musical_ly|bytedancewebview|tiktok/i.test(ua)
            ? 'tiktok'
            : null,
  }
}

export function isTestRequest(req: Request): boolean {
  return TEST_UA.test(req.headers.get('user-agent') ?? '')
}

export function isTestEmail(email: string | null | undefined): boolean {
  return !!email && TEST_EMAIL.test(email.trim())
}
