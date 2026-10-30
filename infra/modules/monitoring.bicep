// M21: Log Analytics workspace and Application Insights for the wiki app.
param namePrefix string
param location string

resource logAnalytics "Microsoft.OperationalInsights/workspaces@2022-10-01" = {
  name: "${namePrefix}logs"
  location: location
  sku: {
    name: "PerGB2018"
  }
}

resource appInsights "Microsoft.Insights/components@2020-02-02" = {
  name: "${namePrefix}insights"
  location: location
  kind: "web"
  properties: {
    Application_Type: "web"
    WorkspaceResourceId: logAnalytics.id
  }
}

output logAnalyticsWorkspaceId string = logAnalytics.properties.customerId
output appInsightsId string = appInsights.id