// M21: dev deployment. Scales to zero when idle (minReplicas 0) on a small SKU
// to keep costs low. Deployed automatically on every push to main.
param image string
param location string = resourceGroup().location
param namePrefix string = "wikihub-dev"
param githubRepos string = "wikihub/wiki"
param appBaseUrl string = ""

module main "main.bicep" = {
  name: "main"
  params: {
    namePrefix: namePrefix
    image: image
    location: location
    cpu: "0.5"
    memory: "1Gi"
    minReplicas: 0
    maxReplicas: 2
    githubRepos: githubRepos
    appBaseUrl: appBaseUrl
  }
}

output fqdn string = main.fqdn