import { AnchorIdl, rootNodeFromAnchor } from "@codama/nodes-from-anchor";
import { renderVisitor } from "@codama/renderers-js";
import { createFromRoot } from "codama";
import path from "node:path";
import anchorIdl from "../target/idl/token_transfer_relay.json";

const codama = createFromRoot(rootNodeFromAnchor(anchorIdl as AnchorIdl));

const pathToGeneratedFolder = path.join(
  __dirname,
  "../codama-generated",
  "token-transfer-relay",
);
codama.accept(renderVisitor(pathToGeneratedFolder));
