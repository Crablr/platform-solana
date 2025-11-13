import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  createAssociatedTokenAccount,
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { BN } from "bn.js";
import { expect } from "chai";
import { TokenTransferRelay } from "../target/types/token_transfer_relay";
import { expectRevert, programPaidBy, rpcWithSignature } from "./utils";
import { toBufferLE } from "bigint-buffer";

describe("token-transfer-relay", () => {
  // Configure the client to use the local cluster
  anchor.setProvider(anchor.AnchorProvider.env());

  const program = anchor.workspace
    .token_transfer_relay as Program<TokenTransferRelay>;
  const provider = anchor.AnchorProvider.env();
  const connection = provider.connection;

  // Setup test accounts
  const depositorKeypair = Keypair.generate();
  const receiverKeypair = Keypair.generate();

  before(async () => {
    await program.methods.initialize({ devnet: {} }).rpc();

    // Fund the payer account
    await connection.confirmTransaction({
      ...(await connection.getLatestBlockhash()),
      signature: await connection.requestAirdrop(
        depositorKeypair.publicKey,
        10 ** 10,
      ),
    });
  });

  it("should not initialize twice the program", async () => {
    await expectRevert(
      program.methods.initialize({ devnet: {} }).rpc(),
      "already in use",
    );
  });

  for (const [tokenProgramId, programName, transferUid] of [
    [TOKEN_2022_PROGRAM_ID, "SPL_2022", 1n],
    [TOKEN_PROGRAM_ID, "SPL", 2n],
  ] as const) {
    describe(`with ${programName}`, () => {
      const TOKEN_DECIMALS = 8;
      const SOLANA_CHAIN_ID = Buffer.from([0]); // Cluster.Devnet
      const transferUidBytes = toBufferLE(transferUid, 16);
      const mintKeypair = Keypair.generate();
      const relayPda = PublicKey.findProgramAddressSync(
        [Buffer.from("relay")],
        program.programId,
      )[0];
      const depositorTokenAccount = getAssociatedTokenAddressSync(
        mintKeypair.publicKey,
        depositorKeypair.publicKey,
        false,
        tokenProgramId,
      );
      const relayTransferPda = PublicKey.findProgramAddressSync(
        [Buffer.from("relay_transfer"), relayPda.toBuffer(), transferUidBytes],
        program.programId,
      )[0];
      const relayTokenAccount = getAssociatedTokenAddressSync(
        mintKeypair.publicKey,
        relayPda,
        true,
        tokenProgramId,
      );

      before(async () => {
        // Create mint
        await createMint(
          connection,
          depositorKeypair,
          depositorKeypair.publicKey,
          depositorKeypair.publicKey,
          TOKEN_DECIMALS,
          mintKeypair,
          undefined,
          tokenProgramId,
        );

        await createAssociatedTokenAccount(
          connection,
          depositorKeypair,
          mintKeypair.publicKey,
          depositorKeypair.publicKey,
          undefined,
          tokenProgramId,
        );

        await mintTo(
          connection,
          depositorKeypair,
          mintKeypair.publicKey,
          depositorTokenAccount,
          depositorKeypair.publicKey,
          50n * 10n ** BigInt(TOKEN_DECIMALS),
          undefined,
          undefined,
          tokenProgramId,
        );
      });

      it("should reserve transfer tokens correctly", async () => {
        const transferValue = 20n * 10n ** BigInt(TOKEN_DECIMALS);
        const transferValueBytes = Buffer.alloc(8);
        transferValueBytes.writeBigUInt64LE(transferValue);

        const signatureExpiration = Math.floor(Date.now() / 1000) + 5;
        const signatureExpirationBytes = Buffer.alloc(8);
        signatureExpirationBytes.writeBigUInt64LE(BigInt(signatureExpiration));

        const messageBytes = Buffer.concat([
          transferUidBytes,
          toBufferLE(0n, 1),
          mintKeypair.publicKey.toBytes(),
          transferValueBytes,
          signatureExpirationBytes,
          SOLANA_CHAIN_ID,
          relayPda.toBytes(),
        ]);

        await rpcWithSignature(
          {
            connection,
            payer: depositorKeypair,
            message: messageBytes,
            messageSigner: anchor.getProvider().wallet!.payer!,
          },
          await program.methods
            .reserveTransferSpl(
              {
                uid: new BN(transferUid.toString()),
                chargeId: 0,
                amount: new BN(transferValue.toString()),
              },
              new BN(signatureExpiration),
            )
            .accounts({
              tokenProgram: tokenProgramId,
              mint: mintKeypair.publicKey,
              depositor: depositorKeypair.publicKey,
              depositorVault: depositorTokenAccount,
            })
            .signers([depositorKeypair])
            .instruction(),
        );

        // Verify vault balance
        const vaultBalance =
          await connection.getTokenAccountBalance(relayTokenAccount);
        expect(vaultBalance.value.uiAmount).to.equal(
          20,
          "Vault should contain the transferred amount",
        );

        // Verify authority data
        const relayTransferData =
          await program.account.relayTransfer.fetch(relayTransferPda);
        expect(BigInt(relayTransferData.amount.toString())).to.equal(
          transferValue,
          "RelayTranfer account should store transfer amount",
        );

        // Verify depositor remaining balance
        const depositorBalance = await connection.getTokenAccountBalance(
          depositorTokenAccount,
        );
        expect(depositorBalance.value.uiAmount).to.equal(
          30,
          "Depositor should have remaining tokens after transfer",
        );

        // Account should exists
        await program.account.relayTransfer.fetch(relayTransferPda);
      });

      it("should prevent user from executing transfer", async () => {
        // Setup test accounts
        const receiverKeypair = Keypair.generate();

        const receiverTokenAccount = await getOrCreateAssociatedTokenAccount(
          connection,
          anchor.Wallet.local().payer,
          mintKeypair.publicKey,
          receiverKeypair.publicKey,
          undefined,
          undefined,
          undefined,
          tokenProgramId,
        );

        await expectRevert(
          programPaidBy(program, depositorKeypair)
            .methods.executeTransferSpl(new BN(transferUid.toString()))
            .accounts({
              tokenProgram: tokenProgramId,
              depositor: depositorKeypair.publicKey,
              to: receiverKeypair.publicKey,
              mint: mintKeypair.publicKey,
            })
            .rpc(),
          "A has one constraint was violated",
        );

        // Verify vault balance
        const vaultBalance =
          await connection.getTokenAccountBalance(relayTokenAccount);
        expect(vaultBalance.value.uiAmount).to.equal(
          20,
          "Vault should be unchanged",
        );

        // Verify receiver unchanged balance
        const receiverBalance = await connection.getTokenAccountBalance(
          receiverTokenAccount.address,
        );
        expect(receiverBalance.value.uiAmount).to.equal(
          0,
          "Receiver should be unchanged",
        );

        // Account should exists
        await program.account.relayTransfer.fetch(relayTransferPda);
      });

      it("should execute transfer successfully", async () => {
        // Setup test accounts
        const receiverTokenAccount = await getAssociatedTokenAddressSync(
          mintKeypair.publicKey,
          receiverKeypair.publicKey,
          undefined,
          tokenProgramId,
        );

        await program.methods
          .executeTransferSpl(new BN(transferUid.toString()))
          .accounts({
            tokenProgram: tokenProgramId,
            depositor: depositorKeypair.publicKey,
            to: receiverKeypair.publicKey,
            mint: mintKeypair.publicKey,
          })
          .rpc();

        // Verify vault balance
        const vaultBalance =
          await connection.getTokenAccountBalance(relayTokenAccount);
        expect(vaultBalance.value.uiAmount).to.equal(
          0,
          "Vault should be empty",
        );

        // Verify receiver balance
        const receiverBalance =
          await connection.getTokenAccountBalance(receiverTokenAccount);
        expect(receiverBalance.value.uiAmount).to.equal(
          20,
          "Receiver should have received the tokens",
        );

        expect(
          await program.account.relayTransfer.fetchNullable(relayTransferPda),
        ).to.be.null;
      });

      it("should allow to do the flow again", async () => {
        const transferUid = 3n;
        const transferUidBytes = toBufferLE(transferUid, 16);
        const transferValue = 1n * 10n ** BigInt(TOKEN_DECIMALS);
        const transferValueBytes = Buffer.alloc(8);
        transferValueBytes.writeBigUInt64LE(transferValue);

        const signatureExpiration = Math.floor(Date.now() / 1000) + 5;
        const signatureExpirationBytes = Buffer.alloc(8);
        signatureExpirationBytes.writeBigUInt64LE(BigInt(signatureExpiration));

        const messageBytes = Buffer.concat([
          transferUidBytes,
          toBufferLE(0n, 1),
          mintKeypair.publicKey.toBytes(),
          transferValueBytes,
          signatureExpirationBytes,
          SOLANA_CHAIN_ID,
          relayPda.toBytes(),
        ]);

        await rpcWithSignature(
          {
            connection,
            payer: depositorKeypair,
            message: messageBytes,
            messageSigner: anchor.getProvider().wallet!.payer!,
          },
          await program.methods
            .reserveTransferSpl(
              {
                uid: new BN(transferUid.toString()),
                chargeId: 0,
                amount: new BN(transferValue.toString()),
              },
              new BN(signatureExpiration),
            )
            .accounts({
              tokenProgram: tokenProgramId,
              mint: mintKeypair.publicKey,
              depositor: depositorKeypair.publicKey,
              depositorVault: depositorTokenAccount,
            })
            .signers([depositorKeypair])
            .instruction(),
        );

        await program.methods
          .executeTransferSpl(new BN(transferUid.toString()))
          .accounts({
            tokenProgram: tokenProgramId,
            depositor: depositorKeypair.publicKey,
            to: receiverKeypair.publicKey,
            mint: mintKeypair.publicKey,
          })
          .rpc();
      });
    });
  }

  describe("with native tokens", () => {
    const transferValue = 20 * 10 ** 8;
    const transferUid = 3n;
    const TOKEN_DECIMALS = 8;
    const SOLANA_CHAIN_ID = Buffer.from([0]); // Cluster.Devnet
    const transferUidBytes = toBufferLE(3n, 16);
    const relayPda = PublicKey.findProgramAddressSync(
      [Buffer.from("relay")],
      program.programId,
    )[0];
    const relayTransferPda = PublicKey.findProgramAddressSync(
      [Buffer.from("relay_transfer"), relayPda.toBuffer(), transferUidBytes],
      program.programId,
    )[0];

    it("should reserve transfer tokens correctly", async () => {
      const depositorInitialBalance = await connection.getBalance(
        depositorKeypair.publicKey,
      );

      const transferValueBytes = Buffer.alloc(8);
      transferValueBytes.writeBigUInt64LE(BigInt(transferValue));

      const signatureExpiration = Math.floor(Date.now() / 1000) + 5;
      const signatureExpirationBytes = Buffer.alloc(8);
      signatureExpirationBytes.writeBigUInt64LE(BigInt(signatureExpiration));

      const messageBytes = Buffer.concat([
        transferUidBytes,
        toBufferLE(0n, 1),
        Buffer.from("native"),
        transferValueBytes,
        signatureExpirationBytes,
        SOLANA_CHAIN_ID,
        relayPda.toBytes(),
      ]);

      const { estimatedFee } = await rpcWithSignature(
        {
          connection,
          payer: depositorKeypair,
          message: messageBytes,
          messageSigner: anchor.getProvider().wallet!.payer!,
        },
        await program.methods
          .reserveTransferNative(
            {
              uid: new BN(transferUid.toString()),
              chargeId: 0,
              amount: new BN(transferValue.toString()),
            },
            new BN(signatureExpiration),
          )
          .accounts({
            depositor: depositorKeypair.publicKey,
          })
          .signers([depositorKeypair])
          .instruction(),
      );

      // Verify vault balance
      const vaultBalance = await connection.getBalance(relayTransferPda);
      const vaultRent = await connection.getMinimumBalanceForRentExemption(
        program.account.relayTransfer.size,
      );
      expect(vaultBalance).to.equal(
        transferValue + vaultRent,
        "Vault should contain the transferred amount",
      );

      // Verify authority data
      const relayTransferData =
        await program.account.relayTransfer.fetch(relayTransferPda);
      expect(relayTransferData.amount.toNumber()).to.equal(
        transferValue,
        "RelayTranfer account should store transfer amount",
      );

      // Verify depositor remaining balance
      const depositorBalance = await connection.getBalance(
        depositorKeypair.publicKey,
      );
      expect(depositorBalance).to.equal(
        depositorInitialBalance - (transferValue + vaultRent + estimatedFee),
        "Depositor should have remaining tokens after transfer",
      );

      // Account should exists
      await program.account.relayTransfer.fetch(relayTransferPda);
    });

    it("should prevent user from executing transfer", async () => {
      const vaultInitialBalance = await connection.getBalance(relayTransferPda);

      // Setup test accounts
      const receiverKeypair = Keypair.generate();

      await expectRevert(
        programPaidBy(program, depositorKeypair)
          .methods.executeTransferNative(new BN(transferUid.toString()))
          .accounts({
            depositor: depositorKeypair.publicKey,
            to: receiverKeypair.publicKey,
          })
          .rpc(),
        "A has one constraint was violated",
      );

      // Verify vault balance
      const vaultBalance = await connection.getBalance(relayTransferPda);
      expect(vaultBalance).to.equal(
        vaultInitialBalance,
        "Vault should be unchanged",
      );

      // Verify receiver unchanged balance
      const receiverBalance = await connection.getBalance(
        receiverKeypair.publicKey,
      );
      expect(receiverBalance).to.equal(0, "Receiver should be unchanged");

      // Account should exists
      await program.account.relayTransfer.fetch(relayTransferPda);
    });

    it("should execute transfer successfully", async () => {
      await program.methods
        .executeTransferNative(new BN(transferUid.toString()))
        .accounts({
          depositor: depositorKeypair.publicKey,
          to: receiverKeypair.publicKey,
        })
        .rpc();

      // Verify vault balance
      const vaultBalance = await connection.getBalance(relayTransferPda);
      expect(vaultBalance).to.equal(0, "Vault should be empty");

      // Verify receiver balance
      const receiverBalance = await connection.getBalance(
        receiverKeypair.publicKey,
      );
      expect(receiverBalance).to.equal(
        transferValue,
        "Receiver should have received the tokens",
      );

      expect(
        await program.account.relayTransfer.fetchNullable(relayTransferPda),
      ).to.be.null;
    });

    it("should allow to do the flow again", async () => {
      const transferUidBytes = toBufferLE(transferUid, 16);
      const transferValue = 1n * 10n ** BigInt(TOKEN_DECIMALS);
      const transferValueBytes = Buffer.alloc(8);
      transferValueBytes.writeBigUInt64LE(transferValue);

      const signatureExpiration = Math.floor(Date.now() / 1000) + 5;
      const signatureExpirationBytes = Buffer.alloc(8);
      signatureExpirationBytes.writeBigUInt64LE(BigInt(signatureExpiration));

      const messageBytes = Buffer.concat([
        transferUidBytes,
        toBufferLE(0n, 1),
        Buffer.from("native"),
        transferValueBytes,
        signatureExpirationBytes,
        SOLANA_CHAIN_ID,
        relayPda.toBytes(),
      ]);

      await rpcWithSignature(
        {
          connection,
          payer: depositorKeypair,
          message: messageBytes,
          messageSigner: anchor.getProvider().wallet!.payer!,
        },
        await program.methods
          .reserveTransferNative(
            {
              uid: new BN(transferUid.toString()),
              chargeId: 0,
              amount: new BN(transferValue.toString()),
            },
            new BN(signatureExpiration),
          )
          .accounts({
            depositor: depositorKeypair.publicKey,
          })
          .signers([depositorKeypair])
          .instruction(),
      );

      await program.methods
        .executeTransferNative(new BN(transferUid.toString()))
        .accounts({
          depositor: depositorKeypair.publicKey,
          to: receiverKeypair.publicKey,
        })
        .rpc();
    });
  });
});
