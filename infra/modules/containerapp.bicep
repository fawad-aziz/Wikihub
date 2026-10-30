// M21: Container Apps managed environment and the wiki app container. Secrets
// (GitHub token, session secret) are pulled from Key Vault at runtime through
// secret references, so no secret value is stored in this repo.
param namePrefix string
param location string
param image string
param logAnalyticsWorkspaceId string
param identityId string
param keyVaultId string
param minReplicas int
param maxReplicas int
param cpu string
param memory string
param githubRepos string
param appBaseUrl string
param authorName string
param authorEmail string

resource managedEnv "Microsoft.AppPlatform/managedEnvironments@2024-03-01" = {
  name: "${namePrefix}env"
  location: location
  properties: {
    appLogsConfiguration: {
      destination: "log-analytics"
      logAnalyticsConfiguration: {
        customerId: logAnalyticsWorkspaceId
        sharedLogStorageAccountId: null
      }
    }
  }
}

resource containerApp "Microsoft.App/containers@2024-03-01" = {
  parent: managedEnv
  name: "${namePrefix}-wiki"
  location: location
  properties: {
    configuration: {
      registries: []
      ingress: {
        external: true
        targetPort: 3000
      }
      secrets: [
        {
          name: "github-token"
          value: {
            keyVault: {
              secretId: "${keyVaultId}/secrets/github-token"
              identity: "userAssigned"
            }
          }
        }
        {
          name: "session-secret"
          value: {
            keyVault: {
              secretId: "${keyVaultId}/secrets/session-secret"
              identity: "userAssigned"
            }
          }
        }
      ]
    }
    template: {
      containers: [
        {
          name: "wikihub"
          image: image
          resources: {
            cpu: json(cpu)
            memory: memory
          }
          env: [
            { name: "PORT", value: "3000" }
            { name: "NODE_ENV", value: "production" }
            { name: "WIKIHUB_GITHUB_REPOS", value: githubRepos }
            { name: "WIKIHUB_APP_BASE_URL", value: appBaseUrl }
            { name: "WIKIHUB_AUTHOR_NAME", value: authorName }
            { name: "WIKIHUB_AUTHOR_EMAIL", value: authorEmail }
            { name: "WIKIHUB_GITHUB_TOKEN", secretRef: "github-token" }
            { name: "WIKIHUB_SESSION_SECRET", secretRef: "session-secret" }
          ]
        }
      ]
      scale: {
        minReplicas: minReplicas
        maxReplicas: maxReplicas
      }
      managedIdentityDefinitions: {
        userAssigned: [
          {
            identity: identityId
          }
        ]
      }
    }
  }
}

output fqdn string = containerApp.properties.configuration.ingress.fqdn
output containerAppId string = containerApp.id