import { describe, expect, it } from 'vitest'
import { forDevice, withAttribution } from '../../api/go'
import { buildCaption } from './InstaCopy'

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Instagram 300.0'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 300.0'
const SPLIT = 'https://gramwell.app/app?android=play'

describe('split short links', () => {
  it('sends Android to Google Play with the link in the install referrer', () => {
    const to = withAttribution(forDevice(SPLIT, ANDROID), 'ig-gap')
    expect(to).toMatch(/^https:\/\/play\.google\.com\/store\/apps\/details\?id=app\.gramwell&referrer=/)
    expect(new URLSearchParams(new URL(to).searchParams.get('referrer')!).get('gw')).toBe('ig-gap')
  })
  it('sends everyone else to the quiz, credited, without the flag', () => {
    expect(withAttribution(forDevice(SPLIT, IPHONE), 'ig-gap')).toBe('https://gramwell.app/app?gw=ig-gap')
  })
  it('leaves ordinary links alone', () => {
    expect(forDevice('https://gramwell.app/app', ANDROID)).toBe('https://gramwell.app/app')
    expect(forDevice('https://example.com/?android=play', ANDROID)).toBe('https://example.com/?android=play')
  })
})

describe('reel caption', () => {
  it('spells out the short link and stays under the Instagram limit', () => {
    const c = buildCaption({ angle: 'gap', cta: 'bio', word: '', short: 'gramwell.app/go/ig-gap', destination: SPLIT })
    expect(c).toContain('gramwell.app/go/ig-gap')
    expect(c.length).toBeLessThan(2200)
    expect(c).not.toMatch(/\bI\b|\bmy\b/)
  })
  it('uses the comment word', () => {
    expect(buildCaption({ angle: 'per100', cta: 'comment', word: 'plants', short: 'x', destination: SPLIT })).toContain('Comment PLANTS')
  })
})
