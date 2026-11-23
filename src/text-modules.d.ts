// Arquivos .md entram no bundle como texto (regra [[rules]] do wrangler.toml).
declare module "*.md" {
  const content: string;
  export default content;
}
