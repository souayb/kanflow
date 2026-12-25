pub struct LocalAccess {
    email: String,
    origin: String,
}

impl LocalAccess {
    pub fn new(host: &str, email: String, frontend: &str) -> Option<Self> {
        let url = reqwest::Url::parse(frontend).ok()?;
        if !matches!(host, "127.0.0.1" | "::1")
            || !matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
            || !matches!(url.scheme(), "http" | "https")
            || email.trim().is_empty()
        {
            return None;
        }
        Some(Self {
            email,
            origin: url.origin().ascii_serialization(),
        })
    }

    pub fn allows(&self, email: Option<&str>, origin: Option<&str>) -> bool {
        email == Some(self.email.as_str()) && origin == Some(self.origin.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_enabled_for_a_designated_local_origin_and_identity() {
        let origin = "http://localhost:5188";
        let email = "local@example.com";
        assert!(LocalAccess::new("0.0.0.0", email.into(), origin).is_none());
        assert!(LocalAccess::new("127.0.0.1", email.into(), "https://example.com").is_none());
        let access = LocalAccess::new("127.0.0.1", email.into(), origin).unwrap();
        assert!(access.allows(Some(email), Some(origin)));
        assert!(!access.allows(Some("other@example.com"), Some(origin)));
        assert!(!access.allows(Some(email), Some("http://localhost:3000")));
        assert!(!access.allows(Some(email), None));
    }
}
