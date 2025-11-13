use anchor_lang::prelude::*;
use anchor_lang::solana_program::hash::hashv;
use anchor_lang::solana_program::sysvar::instructions::{
    load_current_index_checked, load_instruction_at_checked,
};
use error::ErrorCode;
use instructions::*;

mod constants;
mod ed25519;
pub mod error;
mod instructions;

declare_id!("Crab3VG41zLxPMy4WkVvJTip8TrjSY6zjfi8Dv69a5A3");

#[program]
pub mod token_transfer_relay {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, cluster: Cluster) -> Result<()> {
        instructions::initialize(ctx, cluster)
    }

    pub fn reserve_transfer_spl(
        ctx: Context<ReserveTransferSpl>,
        params: instructions::ReserveTransferParams,
        signature_expiration: i64,
    ) -> Result<()> {
        let clock = Clock::get()?;
        if signature_expiration < clock.unix_timestamp {
            return Err(ErrorCode::SigExpired.into());
        }

        // Create message hash from transfer amount
        let mut message: Vec<u8> = vec![];
        message.extend(params.uid.to_le_bytes());
        message.extend(params.charge_id.to_le_bytes());
        message.extend(ctx.accounts.mint.key().to_bytes());
        message.extend(params.amount.to_le_bytes());
        message.extend(signature_expiration.to_le_bytes());
        let cluster_bytes = (match ctx.accounts.relay.cluster {
            Cluster::Devnet => 0u8,
            Cluster::Mainnet => 1u8,
        })
        .to_le_bytes();
        message.extend(cluster_bytes);
        message.extend(ctx.accounts.relay.key().to_bytes());
        let hash = hashv(&[&message]);

        // Verify Ed25519 signature from instruction sysvar
        let current_index = load_current_index_checked(&ctx.accounts.ix_sysvar)?;
        let ed25519_program_instruction =
            load_instruction_at_checked((current_index - 1) as usize, &ctx.accounts.ix_sysvar)?;
        ed25519::verify_ed25519_ix(
            &ed25519_program_instruction,
            ctx.accounts.relay.operator.as_array(),
            &hash.to_bytes(),
        )?;

        instructions::reserve_transfer_spl(ctx, params)
    }

    pub fn reserve_transfer_native(
        ctx: Context<ReserveTransferNative>,
        params: instructions::ReserveTransferParams,
        signature_expiration: i64,
    ) -> Result<()> {
        let clock = Clock::get()?;
        if signature_expiration < clock.unix_timestamp {
            return Err(ErrorCode::SigExpired.into());
        }

        // Create message hash from transfer amount
        let mut message: Vec<u8> = vec![];
        message.extend(params.uid.to_le_bytes());
        message.extend(params.charge_id.to_le_bytes());
        message.extend(b"native");
        message.extend(params.amount.to_le_bytes());
        message.extend(signature_expiration.to_le_bytes());
        let cluster_bytes = (match ctx.accounts.relay.cluster {
            Cluster::Devnet => 0u8,
            Cluster::Mainnet => 1u8,
        })
        .to_le_bytes();
        message.extend(cluster_bytes);
        message.extend(ctx.accounts.relay.key().to_bytes());
        let hash = hashv(&[&message]);

        // Verify Ed25519 signature from instruction sysvar
        let current_index = load_current_index_checked(&ctx.accounts.ix_sysvar)?;
        let ed25519_program_instruction =
            load_instruction_at_checked((current_index - 1) as usize, &ctx.accounts.ix_sysvar)?;
        ed25519::verify_ed25519_ix(
            &ed25519_program_instruction,
            ctx.accounts.relay.operator.as_array(),
            &hash.to_bytes(),
        )?;

        instructions::reserve_transfer_native(ctx, params)
    }

    pub fn execute_transfer_spl(ctx: Context<ExecuteTransferSpl>, uid: u128) -> Result<()> {
        instructions::execute_transfer_spl(ctx, uid)
    }

    pub fn revert_transfer_spl(ctx: Context<ExecuteTransferSpl>, uid: u128) -> Result<()> {
        instructions::revert_transfer_spl(ctx, uid)
    }

    pub fn execute_transfer_native(ctx: Context<ExecuteTransferNative>, uid: u128) -> Result<()> {
        instructions::execute_transfer_native(ctx, uid)
    }

    pub fn revert_transfer_native(ctx: Context<ExecuteTransferNative>, uid: u128) -> Result<()> {
        instructions::revert_transfer_native(ctx, uid)
    }
}
