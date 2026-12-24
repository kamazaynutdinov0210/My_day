//! Port of `apps/api/src/common/decorators/current-user.decorator.ts`
//!
//! NestJS `createParamDecorator` equivalent: returns `request.user` as the auth guard attached it.
//! The original returns `undefined` when no guard ran, so this returns `None` then: no default user.

use axum::extract::Request;

/// `AuthenticatedRequest['user']` from the original.
#[derive(Debug, Clone)]
#[expect(
    dead_code,
    reason = "fields are read by route glue once the auth unit (wave 6) is wired"
)]
pub struct AuthenticatedUser {
    pub id: String,
    pub email: String,
    pub timezone: String,
    /// `sudoVerifiedAt?: Date | null`, kept as the ISO string the API serializes.
    pub sudo_verified_at: Option<String>,
    pub sudo_fresh: Option<bool>,
}

/// `@CurrentUser()`: the user the auth guard attached, or `None` when none was attached.
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by route glue once the auth unit (wave 6) is wired"
    )
)]
pub fn current_user<B>(request: &Request<B>) -> Option<AuthenticatedUser> {
    request.extensions().get::<AuthenticatedUser>().cloned()
}

/// What the auth guard does with `request.user = ...`.
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by the auth guard once the auth unit (wave 6) is wired"
    )
)]
pub fn attach_user<B>(request: &mut Request<B>, user: AuthenticatedUser) {
    request.extensions_mut().insert(user);
}

/// `@CurrentUser() user` as an Axum extractor: never rejects, `None` when no user was attached.
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "used by route handlers once the auth unit (wave 6) is wired"
    )
)]
pub struct CurrentUser(pub Option<AuthenticatedUser>);

impl<S: Send + Sync> axum::extract::FromRequestParts<S> for CurrentUser {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _state: &S,
    ) -> Result<Self, Self::Rejection> {
        Ok(Self(parts.extensions.get::<AuthenticatedUser>().cloned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::FromRequestParts;

    fn user() -> AuthenticatedUser {
        AuthenticatedUser {
            id: "u1".into(),
            email: "a@b.c".into(),
            timezone: "UTC".into(),
            sudo_verified_at: None,
            sudo_fresh: Some(true),
        }
    }

    #[tokio::test]
    async fn extractor_returns_attached_user_or_none() {
        let mut req = Request::new(axum::body::Body::empty());
        let (mut parts, _) = Request::new(axum::body::Body::empty()).into_parts();
        assert!(
            CurrentUser::from_request_parts(&mut parts, &())
                .await
                .unwrap()
                .0
                .is_none()
        );

        attach_user(&mut req, user());
        assert_eq!(current_user(&req).unwrap().id, "u1");
        let (mut parts, _) = req.into_parts();
        let got = CurrentUser::from_request_parts(&mut parts, &())
            .await
            .unwrap()
            .0
            .unwrap();
        assert_eq!(got.email, "a@b.c");
        assert_eq!(got.sudo_fresh, Some(true));
    }
}
