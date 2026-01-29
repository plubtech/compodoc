import { ts } from 'ts-morph';

export interface JSDocParameterTagExt extends ts.JSDocParameterTag {
    parameterName?: ts.Identifier;
}
