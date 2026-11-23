#Global vars
variable "environment" {
  default = {
    rboxe-prod = {
      alias      = "rboxe-prod"
      env        = "prod"
      account_id = "b9525fb43522caa99af27c8a8115e285"
    }
  }
}
