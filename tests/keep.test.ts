import { describe, expect, it } from 'vitest';
import { emptyRow, type Row } from '../src/scan/detect.js';
import { keepSkipped, parseEvidence } from '../src/scan/keep.js';

const row = (domain: string, fields: Partial<Row>): Row => ({ ...emptyRow(), domain, ...fields });

const prev = row('acme.ch', {
  tools: 'wordpress akeneo-pim zendesk shopify',
  cms: 'wordpress', pim: 'akeneo-pim', support: 'zendesk', ecommerce: 'shopify',
  evidence: 'wordpress:generator(WordPress 6.6)+html(/wp-content/) akeneo-pim:ct(acme.cloud.akeneo.com) zendesk:cname(support→acme.zendesk.com) shopify:html(cdn.shopify.com)',
  details: [
    'wordpress: The homepage says it\'s made with "WordPress 6.6" (generator tag)',
    'akeneo-pim: An Akeneo Cloud instance is named like the domain: acme.cloud.akeneo.com',
    'zendesk: support.acme.ch points to acme.zendesk.com (DNS CNAME), a host of this service',
    'shopify: The homepage (https://shop.acme.ch/) contains cdn.shopify.com',
  ].join('\n'),
  languages: 'de fr', title: 'Acme',
});

describe('keeping findings of checks a run skipped', () => {
  it('reads evidence whose signals contain spaces', () => {
    expect([...parseEvidence(prev.evidence).keys()]).toEqual(['wordpress', 'akeneo-pim', 'zendesk', 'shopify']);
    expect(parseEvidence(prev.evidence).get('wordpress')).toEqual(['generator(WordPress 6.6)', 'html(/wp-content/)']);
  });

  it('keeps subdomain and certificate findings when the run skipped those checks', () => {
    const next = row('acme.ch', { tools: 'wordpress', cms: 'wordpress', evidence: 'wordpress:generator(WordPress 6.7)', details: 'wordpress: new', languages: 'de fr en' });
    const out = keepSkipped(prev, next, { subdomains: true, ct: true })!;
    expect(out.tools.split(' ').sort()).toEqual(['akeneo-pim', 'shopify', 'wordpress', 'zendesk']);
    expect(out.support).toBe('zendesk');
    expect(out.pim).toBe('akeneo-pim');
    expect(out.evidence).toContain('wordpress:generator(WordPress 6.7)'); // the new finding, not the old
    expect(out.evidence).toContain('zendesk:cname(support→acme.zendesk.com)');
    expect(out.details).toContain('wordpress: new');
    expect(out.details).toContain('zendesk: support.acme.ch points to');
    expect(out.languages).toBe('de fr en'); // the rest of the row is this scan's
  });

  it('keeps only what the skipped checks found', () => {
    const next = row('acme.ch', { tools: 'wordpress', cms: 'wordpress', evidence: 'wordpress:generator(WordPress 6.7)', details: 'wordpress: new' });
    // Subdomains probed, certificates skipped: only the Akeneo certificate finding carries over.
    expect(keepSkipped(prev, next, { subdomains: false, ct: true })!.tools.split(' ').sort()).toEqual(['akeneo-pim', 'wordpress']);
    // Nothing skipped: the new row as it is.
    expect(keepSkipped(prev, next, { subdomains: false, ct: false })).toBe(next);
  });

  it("doesn't keep a homepage finding the new scan no longer makes", () => {
    const old = row('acme.ch', { tools: 'wordpress', cms: 'wordpress', evidence: 'wordpress:generator(WordPress 6.6)', details: 'wordpress: The homepage (https://www.acme.ch/) says…' });
    expect(keepSkipped(old, null, { subdomains: true, ct: true })).toBeNull();
  });

  it('keeps the previous row when this scan found nothing at all', () => {
    const out = keepSkipped(prev, null, { subdomains: true, ct: false })!;
    expect(out.tools.split(' ').sort()).toEqual(['shopify', 'zendesk']);
    expect(out.cms).toBe('');
    expect(out.evidence).not.toContain('wordpress');
    expect(out.title).toBe('Acme');
  });
});
