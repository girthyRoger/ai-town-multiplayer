terraform {
  required_version = "~> 1.11"

  required_providers {
    digitalocean = {
      source  = "digitalocean/digitalocean"
      version = "~> 2.111"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.1"
    }
  }

  # State lives in a private Spaces bucket the host creates by hand once, in atl1 (deploy/README.md);
  # the environment itself is in var.region. Backend settings cannot use variables, so the
  # endpoint is fixed here.
  # The bucket name comes from `-backend-config="bucket=<name>"` (see backend.hcl.example);
  # credentials only from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in the environment.
  backend "s3" {
    key    = "staging/terraform.tfstate"
    region = "us-east-1"
    endpoints = {
      s3 = "https://atl1.digitaloceanspaces.com"
    }
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_s3_checksum            = true
    use_lockfile                = true
  }
}

# Credentials come from the environment only:
#   DIGITALOCEAN_TOKEN, SPACES_ACCESS_KEY_ID, SPACES_SECRET_ACCESS_KEY (buckets)
#   CLOUDFLARE_API_TOKEN
provider "digitalocean" {}

provider "cloudflare" {}
