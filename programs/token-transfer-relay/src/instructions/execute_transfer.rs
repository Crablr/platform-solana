use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{
    constants::{RELAY_SEED, RELAY_TRANSFER_SEED},
    instructions::{Relay, RelayTransfer},
};

fn transfer_spl(ctx: Context<ExecuteTransferSpl>) -> Result<()> {
    let relay_bump = ctx.bumps.relay;
    let authority_seeds = &[RELAY_SEED, &[relay_bump]];
    let signer_seeds = &[&authority_seeds[..]];

    let cpi_context = CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        TransferChecked {
            from: ctx.accounts.relay_vault.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.to_vault.to_account_info(),
            authority: ctx.accounts.relay.to_account_info(),
        },
        signer_seeds,
    );
    token_interface::transfer_checked(
        cpi_context,
        ctx.accounts.relay_transfer.amount,
        ctx.accounts.mint.decimals,
    )?;

    Ok(())
}

pub fn execute_transfer_spl(ctx: Context<ExecuteTransferSpl>, _: u128) -> Result<()> {
    transfer_spl(ctx)
}

pub fn revert_transfer_spl(ctx: Context<ExecuteTransferSpl>, _: u128) -> Result<()> {
    transfer_spl(ctx)
}

#[derive(Accounts)]
#[instruction(uid: u128)]
pub struct ExecuteTransferSpl<'info> {
    // Non-PDA accounts
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    /// CHECK: Set by trusted operator
    pub depositor: UncheckedAccount<'info>,
    /// CHECK: Set by trusted operator
    pub to: UncheckedAccount<'info>,

    // PDA accounts
    #[account(
        has_one = operator,
        seeds = [RELAY_SEED],
        bump,
    )]
    pub relay: Account<'info, Relay>,
    #[account(
        mut,
        close = depositor,
        seeds = [
            RELAY_TRANSFER_SEED,
            relay.key().as_ref(),
            uid.to_le_bytes().as_ref(),
        ],
        bump
    )]
    pub relay_transfer: Account<'info, RelayTransfer>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = relay,
        associated_token::token_program = token_program
    )]
    pub relay_vault: InterfaceAccount<'info, TokenAccount>,
    #[account(
        init_if_needed,
        payer = operator,
        associated_token::mint = mint,
        associated_token::authority = to,
        associated_token::token_program = token_program
    )]
    pub to_vault: InterfaceAccount<'info, TokenAccount>,

    // Solana system accounts
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,

    // Signer/payer
    #[account(mut)]
    pub operator: Signer<'info>,
}

fn transfer_native(ctx: Context<ExecuteTransferNative>) -> Result<()> {
    ctx.accounts
        .relay_transfer
        .sub_lamports(ctx.accounts.relay_transfer.amount)?;
    ctx.accounts
        .to
        .add_lamports(ctx.accounts.relay_transfer.amount)?;

    Ok(())
}

pub fn execute_transfer_native(ctx: Context<ExecuteTransferNative>, _: u128) -> Result<()> {
    transfer_native(ctx)
}

pub fn revert_transfer_native(ctx: Context<ExecuteTransferNative>, _: u128) -> Result<()> {
    transfer_native(ctx)
}

#[derive(Accounts)]
#[instruction(uid: u128)]
pub struct ExecuteTransferNative<'info> {
    #[account(mut)]
    /// CHECK: Set by trusted operator
    pub depositor: UncheckedAccount<'info>,
    #[account(mut)]
    /// CHECK: Set by trusted operator
    pub to: UncheckedAccount<'info>,

    // PDA accounts
    #[account(
        has_one = operator,
        seeds = [RELAY_SEED],
        bump,
    )]
    pub relay: Account<'info, Relay>,
    #[account(
        mut,
        close = depositor,
        seeds = [
            RELAY_TRANSFER_SEED,
            relay.key().as_ref(),
            uid.to_le_bytes().as_ref(),
        ],
        bump
    )]
    pub relay_transfer: Account<'info, RelayTransfer>,

    // Solana system accounts
    pub system_program: Program<'info, System>,

    // Signer/payer
    #[account(mut)]
    pub operator: Signer<'info>,
}
