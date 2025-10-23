use anchor_lang::prelude::*;

use crate::constants::RELAY_SEED;

pub fn initialize(ctx: Context<Initialize>, cluster: Cluster) -> Result<()> {
    ctx.accounts.relay.cluster = cluster;
    ctx.accounts.relay.operator = ctx.accounts.signer.key();
    Ok(())
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    // PDA account
    #[account(
        init,
        payer = signer,
        space = 8 + Relay::INIT_SPACE,
        seeds = [RELAY_SEED],
        bump,
    )]
    pub relay: Account<'info, Relay>,

    // Solana system account
    pub system_program: Program<'info, System>,

    // Signer/payer
    #[account(mut)]
    pub signer: Signer<'info>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub enum Cluster {
    Devnet,
    Mainnet,
}

impl anchor_lang::Space for Cluster {
    const INIT_SPACE: usize = 1;
}

#[account]
#[derive(InitSpace)]
pub struct Relay {
    pub cluster: Cluster,
    pub operator: Pubkey,
}
