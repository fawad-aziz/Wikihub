// M21: Key Vault, a user-assigned managed identity, and the role assignments
// the identity needs. Secret values live in the vault; nothing is stored here.
param namePrefix string
param location string
param registryId string

resource userIdentity "Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31" = {
  name: "${namePrefix}-mi"
  location: location
}

resource keyVault "Microsoft.KeyVault/vaults@2023-07-01" = {
  name: "${namePrefix}kv"
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: "A"
      name: "standard"
    }
    accessPolicies: [
      {
        tenantId: subscription().tenantId
        objectId: userIdentity.properties.principalId
        permissions: {
          secrets: ["get", "list", "set", "delete"]
        }
        roleDefinitionId: "00482a5a-887f-4fb3-b363-3b7fe8e74483"
      }
    ]
  }
}

resource kvSecretsRole "Microsoft.Authorization/roleAssignments@2022-04-01" = {
  scope: keyVault
  name: guid(keyVault.id, userIdentity.id, "kvsecretsuser")
  properties: {
    roleDefinitionId: subscription().resourceId("Microsoft.Authorization/roleDefinitions", "bee7693c-43fc-4e78-a8c6-9fc8cf448f60")
    principalId: userIdentity.properties.principalId
    principalType: "ServicePrincipal"
  }
}

resource acrPushRole "Microsoft.Authorization/roleAssignments@2022-04-01" = {
  scope: registryId
  name: guid(registryId, userIdentity.id, "acrpush")
  properties: {
    roleDefinitionId: subscription().resourceId("Microsoft.Authorization/roleDefinitions", "8311c67b-ad74-4402-87e5-a8938c2dc4f0")
    principalId: userIdentity.properties.principalId
    principalType: "ServicePrincipal"
  }
}

output identityId string = userIdentity.id
output identityPrincipalId string = userIdentity.properties.principalId
output keyVaultId string = keyVault.id
output keyVaultName string = keyVault.name