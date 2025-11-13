use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions::ID as IX_ID;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::constants::{RELAY_SEED, RELAY_TRANSFER_SEED};
use crate::instructions::Relay;

pub fn reserve_transfer_spl(
    ctx: Context<ReserveTransferSpl>,
    params: ReserveTransferParams,
) -> Result<()> {
    ctx.accounts.relay_transfer.amount = params.amount;

    let cpi_accounts = TransferChecked {
        from: ctx.accounts.depositor_vault.to_account_info(),
        mint: ctx.accounts.mint.to_account_info(),
        to: ctx.accounts.relay_vault.to_account_info(),
        authority: ctx.accounts.depositor.to_account_info(),
    };
    let cpi_program = ctx.accounts.token_program.to_account_info();
    let cpi_context = CpiContext::new(cpi_program, cpi_accounts);
    token_interface::transfer_checked(cpi_context, params.amount, ctx.accounts.mint.decimals)?;

    Ok(())
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct ReserveTransferParams {
    pub uid: u128,
    pub charge_id: u8,
    pub amount: u64,
}

#[derive(Accounts)]
#[instruction(params: ReserveTransferParams)]
pub struct ReserveTransferSpl<'info> {
    // Non-PDA accounts
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub depositor_vault: InterfaceAccount<'info, TokenAccount>,

    // PDA accounts
    #[account(
        seeds = [RELAY_SEED],
        bump,
    )]
    pub relay: Account<'info, Relay>,
    #[account(
        init,
        space = 8 + RelayTransfer::INIT_SPACE,
        payer = depositor,
        seeds = [
            RELAY_TRANSFER_SEED,
            relay.key().as_ref(),
            params.uid.to_le_bytes().as_ref()
        ],
        bump
    )]
    pub relay_transfer: Account<'info, RelayTransfer>,
    #[account(
        init_if_needed,
        payer = depositor,
        associated_token::mint = mint,
        associated_token::authority = relay,
        associated_token::token_program = token_program
    )]
    pub relay_vault: InterfaceAccount<'info, TokenAccount>,

    // Instructions sysvar
    /// CHECK: Instructions sysvar for Ed25519 verification
    #[account(address = IX_ID)]
    pub ix_sysvar: AccountInfo<'info>,

    // Solana system accounts
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,

    // Signer/payer
    #[account(mut)]
    pub depositor: Signer<'info>,
}

pub fn reserve_transfer_native(
    ctx: Context<ReserveTransferNative>,
    params: ReserveTransferParams,
) -> Result<()> {
    ctx.accounts.relay_transfer.amount = params.amount;

    let ix = anchor_lang::solana_program::system_instruction::transfer(
        &ctx.accounts.depositor.key(),
        &ctx.accounts.relay_transfer.key(),
        params.amount,
    );

    anchor_lang::solana_program::program::invoke(
        &ix,
        &[
            ctx.accounts.depositor.to_account_info(),
            ctx.accounts.relay_transfer.to_account_info(),
        ],
    )?;

    Ok(())
}

#[derive(Accounts)]
#[instruction(params: ReserveTransferParams)]
pub struct ReserveTransferNative<'info> {
    // PDA accounts
    #[account(
        seeds = [RELAY_SEED],
        bump,
    )]
    pub relay: Account<'info, Relay>,
    #[account(
        init,
        space = 8 + RelayTransfer::INIT_SPACE,
        payer = depositor,
        seeds = [
            RELAY_TRANSFER_SEED,
            relay.key().as_ref(),
            params.uid.to_le_bytes().as_ref()
        ],
        bump
    )]
    pub relay_transfer: Account<'info, RelayTransfer>,

    // Instructions sysvar
    /// CHECK: Instructions sysvar for Ed25519 verification
    #[account(address = IX_ID)]
    pub ix_sysvar: AccountInfo<'info>,

    // Solana system accounts
    pub system_program: Program<'info, System>,

    // Signer/payer
    #[account(mut)]
    pub depositor: Signer<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct RelayTransfer {
    pub amount: u64,
}
