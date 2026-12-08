// Build the API method index from the declarations installed with this D3 release.
import ts from "typescript";
import * as d3 from "d3";
import {createRequire} from "node:module";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";

const require = createRequire(import.meta.url);
const declarations = path.join(path.dirname(require.resolve("@types/d3/package.json")), "index.d.ts");
const program = ts.createProgram([declarations], {
  target: ts.ScriptTarget.ES2021, moduleResolution: ts.ModuleResolutionKind.Node10, skipLibCheck: true,
});
const checker = program.getTypeChecker();
const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(declarations));
const methods = new Map();
for (const exported of checker.getExportsOfModule(moduleSymbol)) {
  const name = exported.name;
  if (typeof d3[name] !== "function") continue;
  const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
  const at = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (!at) continue;
  const factory = checker.getTypeOfSymbolAtLocation(symbol, at);
  for (const signature of factory.getCallSignatures()) {
    const result = checker.getReturnTypeOfSignature(signature);
    for (const member of result.getProperties()) {
      const declaration = member.declarations?.find(d => d.getSourceFile().fileName.includes("/@types/d3-"));
      if (!declaration) continue;
      const api = `d3.${name}(...).${member.name}`;
      if (methods.has(api)) continue;
      const overloads = checker.getTypeOfSymbolAtLocation(member, declaration).getCallSignatures();
      if (!overloads.length) continue;
      const library = declaration.getSourceFile().fileName.split("/@types/")[1].split("/")[0];
      const examples = overloads.slice(0, 3).map(s => member.name + checker.signatureToString(s));
      const doc = ts.displayPartsToString(member.getDocumentationComment(checker)).split("\n")[0];
      methods.set(api, [library, member.name, api, examples.join(" | "), doc]);
    }
  }
}
await mkdir(".atlas-build", {recursive:true});
await writeFile(".atlas-build/d3-methods.json", JSON.stringify([...methods.values()]));
