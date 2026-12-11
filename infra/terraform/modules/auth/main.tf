# App sign-in for business owners and staff: an Amazon Cognito user pool with email as the username.
# The React SPA signs in with SRP (the password never leaves the browser) and sends the ID token to the API,
# which verifies it against the pool's JWKS (src/zariya/auth.py). Business membership and roles live in
# DynamoDB, not in Cognito, so one person can belong to several businesses. Only "platform_admin" is a
# Cognito group (Zariya operators).

variable "name" { type = string }
variable "callback_urls" {
  type    = list(string)
  default = []
}

resource "aws_cognito_user_pool" "this" {
  name                     = "${var.name}-users"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  deletion_protection      = "ACTIVE"
  mfa_configuration        = "OPTIONAL"

  software_token_mfa_configuration { enabled = true }

  username_configuration { case_sensitive = false }

  password_policy {
    minimum_length                   = 10
    require_lowercase                = true
    require_uppercase                = false
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 3
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # Cognito's own sender: 50 emails a day per account; enough for the pilot. Switch to SES before launch.
  email_configuration { email_sending_account = "COGNITO_DEFAULT" }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "Zariya AI: aap ka code"
    email_message        = "Zariya AI mein khush aamdeed. Aap ka verification code {####} hai. Yeh code kisi ko na batayein."
  }

  admin_create_user_config { allow_admin_create_user_only = false }

  schema {
    name                = "name"
    attribute_data_type = "String"
    mutable             = true
    required            = false
    string_attribute_constraints {
      min_length = 1
      max_length = 80
    }
  }
}

resource "aws_cognito_user_pool_client" "web" {
  name                          = "${var.name}-web"
  user_pool_id                  = aws_cognito_user_pool.this.id
  generate_secret               = false # public SPA client: a secret in browser code would be visible to everyone
  explicit_auth_flows           = ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true
  auth_session_validity         = 5
  access_token_validity         = 60
  id_token_validity             = 60
  refresh_token_validity        = 7
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
  read_attributes  = ["email", "email_verified", "name"]
  write_attributes = ["email", "name"]
}

resource "aws_cognito_user_group" "platform_admin" {
  name         = "platform_admin"
  user_pool_id = aws_cognito_user_pool.this.id
  description  = "Zariya operators: see every business; every read is audited"
}

output "user_pool_id" { value = aws_cognito_user_pool.this.id }
output "user_pool_arn" { value = aws_cognito_user_pool.this.arn }
output "client_id" { value = aws_cognito_user_pool_client.web.id }
