#===========
## Commons
#=================

locals {
  #Workspace
  data = var.environment[terraform.workspace]

  context = {
    rboxe-prod = local.rboxe-prod
  }

  #Commons
  workspace   = local.context[terraform.workspace]
  prefix      = local.data.alias
  environment = local.data.env
  account_id  = local.data.account_id
}
