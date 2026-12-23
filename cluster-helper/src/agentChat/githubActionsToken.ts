import {
    createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey,
} from 'jose';
import { isString } from 'senaev-utils/src/utils/String/isString';

// https://docs.github.com/en/actions/reference/security/oidc
const GITHUB_ACTIONS_ISSUER = 'https://token.actions.githubusercontent.com';

const REPOSITORY_OWNER = 'senaev';

export const githubActionsKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL(`${GITHUB_ACTIONS_ISSUER}/.well-known/jwks`));

/**
 * The repository (`owner/name`) whose pull request workflow got this token from GitHub. Throws for
 * any other token. GitHub gives no token to the workflow of a pull request from a fork.
 */
export async function verifyPullRequestWorkflowToken({
    token, audience, keys,
}: {
    token: string;
    audience: string;
    keys: JWTVerifyGetKey;
}): Promise<string> {
    const { payload } = await jwtVerify(token, keys, {
        issuer: GITHUB_ACTIONS_ISSUER,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp'],
    });
    const {
        repository, repository_owner: owner, event_name: eventName,
    } = payload;

    if (!isString(repository) || owner !== REPOSITORY_OWNER || eventName !== 'pull_request') {
        throw new Error('The token is not from a pull request workflow of the owner');
    }

    return repository;
}
