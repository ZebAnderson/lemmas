// A forced Git add can bypass .gitignore. Check every path in the Git tree
// before adding that entry to a distributable source archive.
const privateDirectory = /^(?:data|node_modules|backups|\.git|\.wrangler|\.ssh|\.aws|coverage|dist)$/i;
const localConfig =
  /^(?:\.env.*|\.dev\.vars.*|\.npmrc|\.netrc|\.git-credentials|id_(?:rsa|ed25519)|credentials\.json)$/i;
const privateFile =
  /\.(?:db|sqlite\d?)(?:-(?:wal|shm|journal))?$|\.(?:pem|pfx|p12|key|code|log|bak|zip|tgz|tar\.gz)$/i;

export function assertReleasePath(name) {
  const parts = name.split('/');
  if (
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        privateDirectory.test(part) ||
        localConfig.test(part) ||
        privateFile.test(part),
    )
  )
    throw Error('Review excluded path ' + name);
}
