import { AnchorError } from "@coral-xyz/anchor";
import * as anchor from "@coral-xyz/anchor";

import {
  Connection,
  Ed25519Program,
  Keypair,
  SendTransactionError,
  Transaction,
  TransactionInstruction,
  TransactionInstructionCtorFields,
} from "@solana/web3.js";
import { sha256, sha512 } from "@noble/hashes/sha2";
import * as ed25519 from "@noble/ed25519";

ed25519.etc.sha512Sync = sha512;

export const expectRevert = async (promise: Promise<any>, errorMsg: string) => {
  try {
    await promise;
    throw new Error(`Expected a revert: ${errorMsg}`);
  } catch (error) {
    const matchesAnchorError =
      error instanceof AnchorError && error.error.errorMessage === errorMsg;
    const matchesProgramError =
      error instanceof anchor.ProgramError && error.msg === errorMsg;
    const matchesSendTransactionError =
      error instanceof SendTransactionError &&
      error.logs?.some((log) => log.match(errorMsg));
    if (
      !(
        matchesAnchorError ||
        matchesProgramError ||
        matchesSendTransactionError
      )
    ) {
      throw error;
    }
  }
};

export function programPaidBy<IDL extends anchor.Idl>(
  program: anchor.Program<IDL>,
  payer: anchor.web3.Keypair,
): anchor.Program<IDL> {
  return new anchor.Program(
    program.idl,
    new anchor.AnchorProvider(
      anchor.getProvider().connection,
      new anchor.Wallet(payer),
      {},
    ),
  );
}

export async function rpcWithSignature(
  {
    connection,
    payer,
    message,
    messageSigner,
  }: {
    connection: Connection;
    payer: Keypair;
    message: Buffer;
    messageSigner: Keypair;
  },
  ...instructions: Array<
    Transaction | TransactionInstruction | TransactionInstructionCtorFields
  >
) {
  const messageHash = sha256(message);
  const signature = ed25519.sign(
    messageHash,
    messageSigner.secretKey.slice(0, 32),
  );

  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash();
  const transaction = new Transaction({
    feePayer: payer.publicKey,
    blockhash,
    lastValidBlockHeight,
  })
    .add(
      Ed25519Program.createInstructionWithPublicKey({
        publicKey: messageSigner.publicKey.toBytes(),
        message: messageHash,
        signature,
      }),
    )
    .add(...instructions);
  transaction.sign(payer);

  const txId = await connection.sendRawTransaction(transaction.serialize());
  await connection.confirmTransaction({
    blockhash,
    lastValidBlockHeight,
    signature: txId,
  });

  return {
    estimatedFee: (await transaction.getEstimatedFee(connection)) ?? 0,
  };
}
