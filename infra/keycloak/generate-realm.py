"""Generates infra/keycloak/nordflix-realm.json (Keycloak realm import file).

Kept as a generator so the embedded user-profile JSON string and the demo users stay consistent.
Usage (from the repo root): python infra/keycloak/generate-realm.py infra/keycloak/nordflix-realm.json
"""
import json
import sys
from pathlib import Path

DEMO_PASSWORD = "Nordflix123!"  # fake, documented in .env.example

user_profile = {
    "attributes": [
        {"name": "username", "displayName": "${username}",
         "validations": {"length": {"min": 3, "max": 255}, "username-prohibited-characters": {},
                         "up-username-not-idn-homograph": {}},
         "permissions": {"view": ["admin", "user"], "edit": ["admin", "user"]}, "multivalued": False},
        {"name": "email", "displayName": "${email}",
         "validations": {"email": {}, "length": {"max": 255}},
         "required": {"roles": ["user"]},
         "permissions": {"view": ["admin", "user"], "edit": ["admin", "user"]}, "multivalued": False},
        {"name": "firstName", "displayName": "${firstName}",
         "validations": {"length": {"max": 255}, "person-name-prohibited-characters": {}},
         "required": {"roles": ["user"]},
         "permissions": {"view": ["admin", "user"], "edit": ["admin", "user"]}, "multivalued": False},
        {"name": "lastName", "displayName": "${lastName}",
         "validations": {"length": {"max": 255}, "person-name-prohibited-characters": {}},
         "required": {"roles": ["user"]},
         "permissions": {"view": ["admin", "user"], "edit": ["admin", "user"]}, "multivalued": False},
        # Home country chosen at registration. Decides the PostgreSQL shard (FI -> pg-fi, SE -> pg-se).
        {"name": "country", "displayName": "Country",
         "validations": {"options": {"options": ["FI", "SE"]}},
         "annotations": {"inputType": "select", "inputOptionLabels": {"FI": "Finland", "SE": "Sweden"}},
         "required": {"roles": ["user"]},
         "permissions": {"view": ["admin", "user"], "edit": ["admin"]}, "multivalued": False},
    ],
    "groups": [{"name": "user-metadata", "displayHeader": "User metadata",
                "displayDescription": "Attributes, which refer to user metadata"}],
}

roles = [
    {"name": "account_owner", "description": "Pays for the account; manages profiles and subscription"},
    {"name": "profile_user", "description": "Watches content under one of the account's profiles"},
    {"name": "content_manager", "description": "Staff: uploads content and edits the catalogue"},
    {"name": "support_agent", "description": "Staff: helps customers, limited read access"},
    {"name": "offline_access", "description": "${role_offline-access}"},
    {"name": "uma_authorization", "description": "${role_uma_authorization}"},
    # Every self-registered user becomes an account owner who can also watch.
    {"name": "default-roles-nordflix", "description": "${role_default-roles}", "composite": True,
     "composites": {"realm": ["offline_access", "uma_authorization", "account_owner", "profile_user"]}},
]

web_client = {
    "clientId": "nordflix-web",
    "name": "Nordflix web app",
    "enabled": True,
    "publicClient": True,
    "protocol": "openid-connect",
    "standardFlowEnabled": True,
    # Password grant lets scripts/tests fetch a token with curl. Prototype only.
    "directAccessGrantsEnabled": True,
    "implicitFlowEnabled": False,
    "serviceAccountsEnabled": False,
    "rootUrl": "${NORDFLIX_WEB_URL}",
    "baseUrl": "/",
    "redirectUris": ["${NORDFLIX_WEB_URL}/*", "http://localhost:5173/*"],
    "webOrigins": ["+"],
    "attributes": {
        "pkce.code.challenge.method": "S256",
        "post.logout.redirect.uris": "+",
    },
    "protocolMappers": [
        {"name": "country", "protocol": "openid-connect",
         "protocolMapper": "oidc-usermodel-attribute-mapper", "consentRequired": False,
         "config": {"user.attribute": "country", "claim.name": "country", "jsonType.label": "String",
                    "id.token.claim": "true", "access.token.claim": "true",
                    "userinfo.token.claim": "true", "introspection.token.claim": "true"}},
        # The backend checks that tokens were issued for it (aud = nordflix-api).
        {"name": "nordflix-api-audience", "protocol": "openid-connect",
         "protocolMapper": "oidc-audience-mapper", "consentRequired": False,
         "config": {"included.custom.audience": "nordflix-api", "id.token.claim": "false",
                    "access.token.claim": "true", "introspection.token.claim": "true"}},
    ],
}

# Demo users come from demo-users.json (next to this script), which the backend seed also reads,
# so Keycloak user ids and PostgreSQL accounts always match.
DEMO_USERS_FILE = Path(__file__).with_name("demo-users.json")
demo_users = json.loads(DEMO_USERS_FILE.read_text(encoding="utf-8"))["users"]

users = []
for demo in demo_users:
    staff_roles = demo.get("staffRoles", [])
    users.append({
        "id": demo["id"],
        "username": demo["email"],
        "email": demo["email"],
        "emailVerified": True,
        "enabled": True,
        "firstName": demo["firstName"],
        "lastName": demo["lastName"],
        "attributes": {"country": [demo["country"]]},
        "credentials": [{"type": "password", "value": DEMO_PASSWORD, "temporary": False}],
        # Staff do not get the customer roles.
        "realmRoles": staff_roles if staff_roles else ["default-roles-nordflix"],
    })

realm = {
    "realm": "nordflix",
    "displayName": "Nordflix",
    "enabled": True,
    "sslRequired": "external",
    "registrationAllowed": True,
    "registrationEmailAsUsername": True,
    "loginWithEmailAllowed": True,
    "duplicateEmailsAllowed": False,
    "rememberMe": True,
    "resetPasswordAllowed": False,
    "verifyEmail": False,
    "accessTokenLifespan": 900,
    "ssoSessionIdleTimeout": 3600,
    "internationalizationEnabled": True,
    "supportedLocales": ["en", "fi", "sv"],
    "defaultLocale": "en",
    "roles": {"realm": roles},
    "defaultRole": {"name": "default-roles-nordflix"},
    "clients": [web_client],
    "users": users,
    "components": {
        "org.keycloak.userprofile.UserProfileProvider": [{
            "providerId": "declarative-user-profile",
            "subComponents": {},
            "config": {"kc.user.profile.config": [json.dumps(user_profile, ensure_ascii=False)]},
        }]
    },
}

with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as handle:
    json.dump(realm, handle, indent=2, ensure_ascii=False)
    handle.write("\n")
print("wrote", sys.argv[1], "with", len(users), "users")
