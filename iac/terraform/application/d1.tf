resource "cloudflare_d1_database" "main" {
  account_id = local.account_id
  name       = local.workspace.d1.name

  lifecycle {
    prevent_destroy = true
  }
}
