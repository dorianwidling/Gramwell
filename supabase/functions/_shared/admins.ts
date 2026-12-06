/** The dashboard's admins: the ADMIN_EMAILS function secret (set from the GitHub secret of the same name). */
export function parseEmails(raw: string | undefined): string[] {
  // Commas, semicolons, spaces or line breaks between emails all work; stray quotes are ignored.
  return (raw ?? '')
    .replace(/^\s*[A-Z_]+\s*=/, '')
    .split(/[\s,;]+/)
    .map((s) =>
      s
        .replace(/^["'<]+|["'>]+$/g, '')
        .trim()
        .toLowerCase(),
    )
    .filter((s) => s.includes('@'))
}

export const admins = () => parseEmails(Deno.env.get('ADMIN_EMAILS'))
