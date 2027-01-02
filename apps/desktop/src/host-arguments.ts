/**
 * The command line of the host the desktop app starts. Each value is joined to
 * its option: a random token may begin with a dash, and on its own would be
 * taken for another option.
 */
export function hostArguments(vault: string, token: string, staticDir: string, data: string): string[] {
  return [`--vault=${vault}`, '--port=0', `--token=${token}`, `--static=${staticDir}`, `--data=${data}`]
}
