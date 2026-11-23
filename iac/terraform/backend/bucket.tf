resource "cloudflare_r2_bucket" "state" {
  account_id = local.account_id
  name       = "bot-atendimento-terraform-state"

  lifecycle {
    prevent_destroy = true
  }
}