/**
 * One layout for every RUHMAYA email. Each email lists its content once, and both the plain text and the HTML come
 * from that list. The HTML uses tables and inline styles because Gmail and Outlook ignore most other CSS.
 */

/** A detail such as the session time. `text` is its plain-text line when that differs from "label: value". */
type Fact = { label: string; value: string; text?: string };
/** A link, shown as a button. `showUrl` also prints the address, for links people copy to another device. */
type Action = { lead: string; button: string; url: URL; showUrl?: boolean };
/** Longer fixed copy. Blank lines separate its sections; with `titled`, the first line of each is a heading. */
type Copy = { copy: string; titled?: boolean };
/** A one-time code, and the sentence that carries it in plain text. */
type Code = { code: string; text: string };
export type Block = string | Fact | Action | Copy | Code;

export type EmailContent = {
  subject: string;
  heading: string;
  /** The end of the heading, set in gold italics like the website's headings. */
  accent?: string;
  /** The line an inbox shows after the subject. */
  preview: string;
  blocks: readonly Block[];
  signOff?: string;
  /** Show these blocks in another order in the HTML. */
  htmlBlocks?: readonly Block[];
};

/**
 * Served by the application from client/public. Emails already sent keep loading this address, so never change or
 * delete the file. For a new logo, add a file with a new version number.
 */
export const emailLogoPath = '/_ruhmaya/assets/email/ruhmaya-logo-v1.png';

const color = {
  navy: '#102951', slate: '#475569', goldDeep: '#a97c2f', goldText: '#805c1b', tint: '#fbf4e4', line: '#d8dfe7', page: '#f6f8fa',
};
const serif = "Georgia,'Times New Roman',serif";
const sans = 'Arial,Helvetica,sans-serif';
const wrap = 'overflow-wrap:anywhere;word-break:break-word';
const body = `font-family:${sans};font-size:19px;line-height:30px;color:${color.slate};${wrap}`;
const table = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';

export function renderEmail(origin: string, { subject, heading, accent, preview, blocks, signOff, htmlBlocks }: EmailContent) {
  const text = [...blocks.map(blockText), ...(signOff ? [signOff] : [])].join('\n\n');
  return { subject, text, html: document(origin, heading, accent, preview, htmlBlocks ?? blocks, signOff) };
}

function blockText(block: Block) {
  if (typeof block === 'string') return block;
  if ('url' in block) return `${block.lead}\n\n${block.url}`;
  if ('copy' in block) return block.copy;
  return block.text ?? ('value' in block ? `${block.label}: ${block.value}` : '');
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function document(origin: string, heading: string, accent: string | undefined, preview: string, blocks: readonly Block[], signOff?: string) {
  const facts = blocks.filter(block => typeof block !== 'string' && 'value' in block);
  const content = blocks.map(block => {
    if (typeof block === 'string') return paragraph(block);
    if ('url' in block) return actionHtml(block);
    if ('copy' in block) return copyHtml(block);
    if ('code' in block) return codeHtml(block.code);
    // All details share one card, in the place of the first.
    return block === facts[0] ? factsHtml(facts) : '';
  });
  if (signOff) content.push(`<p style="margin:32px 0 0;${body};color:${color.navy};font-weight:bold">${escapeHtml(signOff)}</p>`);
  const title = accent && heading.endsWith(accent)
    ? `${escapeHtml(heading.slice(0, -accent.length))}<em style="font-style:italic;color:${color.goldDeep}">${escapeHtml(accent)}</em>`
    : escapeHtml(heading);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<title>${escapeHtml(heading)}</title>
<style>
:root{color-scheme:light;supported-color-schemes:light}
@media (max-width:480px){.rm-pad{padding-left:22px!important;padding-right:22px!important}.rm-title{font-size:28px!important;line-height:36px!important}.rm-page{padding:0!important}}
</style>
</head>
<body style="margin:0;padding:0;background-color:${color.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${color.page}">${escapeHtml(preview)}${'&#8199;&#847; '.repeat(60)}</div>
${table} bgcolor="${color.page}"><tr><td class="rm-page" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${table} bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff">
<tr><td bgcolor="${color.navy}" style="height:14px;font-size:0;line-height:0;border-bottom:2px solid ${color.goldDeep}">&nbsp;</td></tr>
<tr><td align="center" bgcolor="#ffffff" style="padding:16px 20px 12px;border-bottom:1px solid ${color.line}"><img src="${escapeHtml(new URL(emailLogoPath, origin).href)}" width="240" alt="RUHMAYA" style="display:block;width:240px;max-width:100%;height:auto;border:0;font-family:${serif};font-size:30px;line-height:60px;letter-spacing:3px;color:${color.navy}"></td></tr>
<tr><td class="rm-pad" align="left" style="padding:36px 40px 40px;text-align:left">
<h1 class="rm-title" style="margin:0;font-family:${serif};font-size:34px;line-height:42px;font-weight:normal;color:${color.navy};${wrap}">${title}</h1>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="72" style="height:18px;font-size:0;line-height:0;border-bottom:2px solid ${color.goldDeep}">&nbsp;</td></tr></table>
<div style="height:26px;font-size:0;line-height:26px">&nbsp;</div>
${content.filter(Boolean).join('\n')}
</td></tr>
<tr><td bgcolor="${color.navy}" style="height:8px;font-size:0;line-height:0;border-top:2px solid ${color.goldDeep}">&nbsp;</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}

function paragraph(text: string) {
  return `<p style="margin:0 0 20px;${body}">${escapeHtml(text).replaceAll('\n', '<br>')}</p>`;
}

function factsHtml(facts: readonly Fact[]) {
  const rows = facts.map(({ label, value }, index) =>
    `<p style="margin:${index ? 16 : 0}px 0 2px;font-family:${sans};font-size:16px;line-height:22px;color:${color.goldText}">${escapeHtml(label)}</p>` +
    `<p style="margin:0;${body};color:${color.navy};font-weight:bold">${escapeHtml(value).replaceAll('\n', '<br>')}</p>`);
  return `${table} bgcolor="${color.tint}" style="margin:0 0 26px;background-color:${color.tint};border-left:3px solid ${color.goldDeep}"><tr><td style="padding:20px 22px">${rows.join('\n')}</td></tr></table>`;
}

function actionHtml({ lead, button, url, showUrl }: Action) {
  const intro = lead === `${button}:` ? '' : paragraph(lead);
  // Anything but a web, mail or phone address is printed, never linked.
  if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return intro + paragraph(url.href);
  const href = escapeHtml(url.href);
  const address = showUrl
    ? `<p style="margin:-10px 0 26px;font-family:${sans};font-size:17px;line-height:26px;${wrap}"><a href="${href}" style="color:${color.goldText};text-decoration:underline">${href}</a></p>` : '';
  return `${intro}<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px"><tr><td align="center" bgcolor="${color.navy}" style="background-color:${color.navy};border-radius:8px;mso-padding-alt:16px 28px"><a href="${href}" style="display:inline-block;padding:16px 28px;font-family:${sans};font-size:19px;line-height:24px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(button)}</a></td></tr></table>${address}`;
}

function codeHtml(code: string) {
  return `${table} bgcolor="${color.tint}" style="margin:0 0 26px;background-color:${color.tint};border:1px solid ${color.goldDeep}"><tr><td align="center" style="padding:22px 6px 22px 12px;font-family:${sans};font-size:42px;line-height:50px;font-weight:bold;letter-spacing:6px;color:${color.navy}">${escapeHtml(code)}</td></tr></table>`;
}

function copyHtml({ copy, titled }: Copy) {
  return copy.split('\n\n').map((section, index) => {
    const lines = section.split('\n');
    const title = titled ? lines.shift() : undefined;
    const size = index ? 'font-size:22px;line-height:30px' : 'font-size:26px;line-height:34px';
    return (title ? `<h2 style="margin:${index ? 30 : 10}px 0 10px;font-family:${serif};${size};font-weight:normal;color:${color.navy}">${escapeHtml(title)}</h2>` : '') +
      lines.map(copyLine).join('');
  }).join('\n') + '<div style="height:14px;font-size:0;line-height:14px">&nbsp;</div>';
}

/** "1. text" and "•text" become list rows, so that wrapped lines stay clear of the marker. */
function copyLine(line: string) {
  const [, marker, text] = /^(\d+\.|•)\s*(.+)$/.exec(line) ?? [];
  if (!marker) return `<p style="margin:0 0 12px;${body}">${escapeHtml(line)}</p>`;
  return `${table}><tr><td width="32" valign="top" style="width:32px;padding:0 0 10px;${body};color:${color.goldText};font-weight:bold">${marker}</td>` +
    `<td valign="top" style="padding:0 0 10px;${body}">${escapeHtml(text)}</td></tr></table>`;
}
