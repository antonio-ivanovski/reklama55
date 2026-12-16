import { describe, expect, test } from 'bun:test'

import {
  ACCOUNTS_ENABLED,
  ACCOUNT_CAPABILITIES,
  OFFICIAL_ACCOUNT_LINKS,
  WRITES_ENABLED,
  isAccountTierAvailable,
  officialAccountUrl,
} from '#/lib/capabilities'

describe('account capabilities', () => {
  test('accounts and writes are enabled after verified Gate A protocol capture', () => {
    expect(ACCOUNTS_ENABLED).toBe(true)
    expect(WRITES_ENABLED).toBe(true)
  })

  test('all tiers are listed, available and documented', () => {
    expect(ACCOUNT_CAPABILITIES.map((capability) => capability.tier)).toEqual([
      'w1',
      'w2',
      'w3',
      'w4',
      'w5',
    ])
    for (const capability of ACCOUNT_CAPABILITIES) {
      expect(capability.available).toBe(true)
      expect(capability.reason.length).toBeGreaterThan(0)
      expect(capability.label.length).toBeGreaterThan(0)
      expect(capability.labelEn.length).toBeGreaterThan(0)
      expect(isAccountTierAvailable(capability.tier)).toBe(true)
    }
  })

  test('official links point at https reklama5.mk', () => {
    expect(officialAccountUrl()).toBe('https://reklama5.mk/')
    expect(new URL(officialAccountUrl()).protocol).toBe('https:')
    for (const link of OFFICIAL_ACCOUNT_LINKS) {
      const url = new URL(link.url)
      expect(url.protocol).toBe('https:')
      expect(url.hostname).toBe('reklama5.mk')
    }
  })
})
