// M21: Azure Container Registry. No admin user; CI pushes after `az acr login`
// using the OIDC-issued token, so no registry credentials are stored anywhere.
param namePrefix string
param location string

resource registry "Microsoft.ContainerRegistry/registries@2023-01-01-preview" = {
  name: "${namePrefix}acr"
  location: location
  sku: {
    name: "Basic"
  }
  properties: {
    adminUserEnabled: false
  }
}

output registryId string = registry.id
output loginServer string = registry.properties.loginServer