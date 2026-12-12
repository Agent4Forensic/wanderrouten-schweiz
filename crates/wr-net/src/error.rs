#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum NetError {
    #[error("Adresse nicht erlaubt: {0}")]
    NotAllowed(String),
    #[error("Offline-Modus: keine Anfrage nach aussen, nichts Gespeichertes vorhanden")]
    Offline,
    #[error("{0} ist gerade nicht erreichbar (Pause vor dem nächsten Versuch)")]
    BackingOff(String),
    #[error("{host}: HTTP {status}")]
    Status { host: String, status: u16 },
    #[error("Netzwerkfehler: {0}")]
    Http(String),
    #[error("Antwort ist kein gültiges JSON: {0}")]
    BadJson(String),
    #[error("Lokale Datenbank: {0}")]
    Store(String),
}

impl From<wr_store::StoreError> for NetError {
    fn from(e: wr_store::StoreError) -> Self {
        NetError::Store(e.to_string())
    }
}
