terraform {
  required_version = ">= 1.15"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29"
    }
  }
}

provider "cloudflare" {}

terraform {
  backend "s3" {
    bucket = "bot-atendimento-terraform-state"
    key    = "application/cloud_environment.tfstate"
    region = "auto"

    endpoints = {
      s3 = "https://b9525fb43522caa99af27c8a8115e285.r2.cloudflarestorage.com"
    }

    use_path_style              = true
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}