# --- EKS Cluster ---
module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 20.0"

  cluster_name    = "${var.environment}-${var.cluster_name}"
  cluster_version = "1.29"

  vpc_id     = module.vpc.vpc_id
  subnet_ids = module.vpc.private_subnets

  cluster_endpoint_public_access  = true
  cluster_endpoint_private_access = true

  enable_cluster_creator_admin_permissions = true

  cluster_addons = {
    coredns = {
      most_recent = true
    }
    kube-proxy = {
      most_recent = true
    }
    vpc-cni = {
      most_recent = true
    }
    aws-ebs-csi-driver = {
      most_recent = true
    }
  }

  eks_managed_node_groups = {
    general = {
      name = "${var.environment}-general"

      instance_types = ["t3.xlarge"]
      capacity_type  = "ON_DEMAND"

      min_size     = var.environment == "production" ? 3 : 2
      max_size     = var.environment == "production" ? 10 : 5
      desired_size = var.environment == "production" ? 3 : 2

      labels = {
        workload = "general"
      }

      tags = {
        Name = "${var.environment}-general-nodes"
      }
    }

    compute = {
      name = "${var.environment}-compute"

      instance_types = ["c6i.2xlarge"]
      capacity_type  = "SPOT"

      min_size     = 1
      max_size     = 10
      desired_size = 2

      labels = {
        workload = "compute-intensive"
      }

      taints = [
        {
          key    = "workload"
          value  = "compute-intensive"
          effect = "NoSchedule"
        }
      ]

      tags = {
        Name = "${var.environment}-compute-nodes"
      }
    }
  }

  tags = {
    Environment = var.environment
  }
}
