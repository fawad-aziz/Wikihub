// M21: prod deployment. Always keeps at least one replica (minReplicas 1) on a
// larger SKU. Deployed from a version tag behind an environment approval gate.
param image string
param location string = resourceGroup().location
param namePrefix string = "wikihub-prod"
param githubRepos string = "wikihub/wiki"
param appBaseUrl string = ""

module main "main.bicep" = {
  name: "main"
  params: {
    namePrefix: namePrefix
    image: image
    location: location
    cpu: "1"
    memory: "2Gi"
    minReplicas: 1
    maxReplicas: 4
    githubRepos: githubRepos
    appBaseUrl: appBaseUrl
  }
}

output fqdn string = main.fqdn