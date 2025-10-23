use crate::error::ErrorCode;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::ed25519_program::ID as ED25519_ID;
use anchor_lang::solana_program::instruction::Instruction;
use std::convert::TryInto;

/// Verify Ed25519Program instruction fields
pub fn verify_ed25519_ix(ix: &Instruction, pubkey: &[u8], msg: &[u8]) -> Result<()> {
    if ix.program_id != ED25519_ID
        || ix.accounts.len() != 0
        || ix.data.len() != (16 + 64 + 32 + msg.len())
    {
        return Err(ErrorCode::SigVerificationFailed.into());
    }

    check_ed25519_data(&ix.data, pubkey, msg)?;
    Ok(())
}

/// Verify serialized Ed25519Program instruction data
pub fn check_ed25519_data(data: &[u8], pubkey: &[u8], msg: &[u8]) -> Result<()> {
    // Ed25519Program data layout reference:
    // https://github.com/solana-foundation/solana-web3.js/blob/maintenance/v1.x/src/programs/ed25519.ts#L33

    // Parse header fields
    let num_signatures = &[data[0]];
    let padding = &[data[1]];
    let signature_offset = &data[2..=3];
    let signature_instruction_index = &data[4..=5];
    let public_key_offset = &data[6..=7];
    let public_key_instruction_index = &data[8..=9];
    let message_data_offset = &data[10..=11];
    let message_data_size = &data[12..=13];
    let message_instruction_index = &data[14..=15];

    // Parse payload data
    let data_pubkey = &data[16..16 + 32];
    let data_sig = &data[48..48 + 64];
    let data_msg = &data[112..];

    // Calculate expected offset values
    let exp_public_key_offset: u16 = 16;
    let exp_signature_offset: u16 = exp_public_key_offset + pubkey.len() as u16;
    let exp_message_data_offset: u16 = exp_signature_offset + data_sig.len() as u16;
    let exp_num_signatures: u8 = 1;
    let exp_message_data_size: u16 = msg.len().try_into().unwrap();

    // Validate header fields
    if num_signatures != &exp_num_signatures.to_le_bytes()
        || padding != &[0]
        || signature_offset != &exp_signature_offset.to_le_bytes()
        || signature_instruction_index != &u16::MAX.to_le_bytes()
        || public_key_offset != &exp_public_key_offset.to_le_bytes()
        || public_key_instruction_index != &u16::MAX.to_le_bytes()
        || message_data_offset != &exp_message_data_offset.to_le_bytes()
        || message_data_size != &exp_message_data_size.to_le_bytes()
        || message_instruction_index != &u16::MAX.to_le_bytes()
    {
        return Err(ErrorCode::SigVerificationFailed.into());
    }

    // Validate payload data
    if data_pubkey != pubkey || data_msg != msg {
        return Err(ErrorCode::SigVerificationFailed.into());
    }

    Ok(())
}
