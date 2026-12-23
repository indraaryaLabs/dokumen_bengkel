import { makePortfolio } from './portfolio.mjs'
import { portfolioBlob } from './portfolio-blob.mjs'

export const portfolio = makePortfolio(portfolioBlob, Date.now, {
  ownerWorkspaceId: process.env.BENGKEL_OWNER_WORKSPACE_ID || undefined,
})
