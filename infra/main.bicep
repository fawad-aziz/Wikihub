// M21: resource-group entry point. Wires monitoring, registry, identity and the
// Container Apps module together. Dev and prod parameter files call this.
@description("Name prefix for all resources, e.g. wikihub-dev")
param namePrefix string

@description("Container image to deploy, e.g. <registry>.azurecr.io/wikihub:<tag>")
param image string

param location string = resourceGroup().location
param cpu string = "0.5"
param memory string = "1Gi"
param minReplicas int = 1
param maxReplicas int = 3

@description("Comma-separated list of owner/repo wiki repositories to expose")
param githubRepos string

@description("Public base URL of the deployed app")
param appBaseUrl string
param authorName string = "Wikihub"
param authorEmail string = "wikihub@local"

module monitoring "modules/monitoring.bicep" = {
  name: "monitoring"
  params: {
    namePrefix: namePrefix
    location: location
  }
}

module registry "modules/registry.bicep" = {
  name: "registry"
  params: {
    namePrefix: namePrefix
    location: location
  }
}

module identity "modules/identity.bicep" = {
  name: "identity"
  params: {
    namePrefix: namePrefix
    location: location
    registryId: registry.registryId
  }
}

module containerApp "modules/containerapp.bicep" = {
  name: "containerapp"
  params: {
    namePrefix: namePrefix
    location: location
    image: image
    logAnalyticsWorkspaceId: monitoring.logAnalyticsWorkspaceId
    identityId: identity.identityId
    keyVaultId: identity.keyVaultId
    minReplicas: minReplicas
    maxReplicas: maxReplicas
    cpu: cpu
    memory: memory
    githubRepos: githubRepos
    appBaseUrl: appBaseUrl
    authorName: authorName
    authorEmail: authorEmail
  }
}

output fqdn string = containerApp.fqdn