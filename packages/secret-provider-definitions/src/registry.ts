import { makeSecretProviderDefinitionRegistry } from "@gentic/secret-provider-core/shared/definition";
import * as OnePassword from "@gentic/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
