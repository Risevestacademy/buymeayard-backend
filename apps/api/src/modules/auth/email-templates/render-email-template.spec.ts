import { renderEmailTemplate } from './render-email-template';

describe('renderEmailTemplate', () => {
  const vars = {
    creatorName: 'Adeola',
    materialName: 'Adire',
    yards: '2 yards',
    amountPaid: '₦5,100.00',
    date: '7 Dec 2026',
    reference: 'ref-1',
    thankYouMessage: 'Thanks!',
    swatchColor: '#7F3516',
    pageUrl: 'https://buymeayard.com/adeola',
    appUrl: 'https://buymeayard.com',
    logoUrl: 'https://cdn/logo.png',
  };

  it('keeps a conditional block only when its value is set', () => {
    const withThumb = renderEmailTemplate('supporter-receipt', {
      ...vars,
      thumbUrl: 'https://cdn/t.png',
    });
    expect(withThumb).toContain('https://cdn/t.png');

    const without = renderEmailTemplate('supporter-receipt', {
      ...vars,
      noThumb: 'yes',
    });
    expect(without).not.toContain('<img src="" ');
    expect(without).not.toContain('{{#if');
    expect(without).not.toContain('{{/if}}');
  });

  it('escapes values and leaves no placeholders behind', () => {
    const html = renderEmailTemplate('supporter-receipt', {
      ...vars,
      creatorName: '<b>Ada</b> & co',
    });
    expect(html).toContain('&lt;b&gt;Ada&lt;/b&gt; &amp; co');
    expect(html).not.toMatch(/\{\{/);
  });

  it('still renders the existing templates', () => {
    const html = renderEmailTemplate('welcome', {
      name: 'Ada',
      logoUrl: 'https://cdn/logo.png',
      appUrl: 'https://buymeayard.com',
      dashboardUrl: 'https://buymeayard.com/dashboard',
    });
    expect(html).toContain('Welcome to Buy Me a Yard, Ada');
  });
});
