import { expect, test } from 'vitest'
import { inAppBrowser } from './googleAuth'

test('spots the in-app browsers where Google refuses to sign people in', () => {
  expect(inAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 390.0.0.0')).toBe('Instagram')
  expect(inAppBrowser('Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) Chrome/140 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500.0]')).toBe('Facebook')
  expect(inAppBrowser('Mozilla/5.0 (iPhone) Mobile/15E148 musical_ly_39.0 BytedanceWebview')).toBe('TikTok')
})

test('leaves normal browsers alone', () => {
  expect(inAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1')).toBeNull()
  expect(inAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36')).toBeNull()
})
