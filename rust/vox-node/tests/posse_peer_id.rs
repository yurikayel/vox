//! Posse do `peerId`: uma conexão não toma um par ativo sem o token de retomada
//! (mesma regra do relay em Python, `relay/test_signaling_posse_peerid.py`).

use std::net::{TcpListener, TcpStream};

use vox_node::registry::{PeerRegistry, PeerSender, RegisterError, Registered};

/// Remetente real ligado a um socket local; nenhum quadro é lido nestes testes.
fn remetente() -> (PeerSender, TcpListener) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind local");
    let stream = TcpStream::connect(listener.local_addr().expect("addr")).expect("connect local");
    (PeerSender::spawn(stream, 4), listener)
}

fn registrar(
    registry: &PeerRegistry,
    conn_id: u64,
    token: Option<&str>,
) -> Result<Registered, RegisterError> {
    let (sender, _listener) = remetente();
    registry.register(
        "alvo".to_string(),
        conn_id,
        sender,
        String::new(),
        None,
        token,
    )
}

fn com_dono() -> (PeerRegistry, String) {
    let registry = PeerRegistry::new();
    let token = registrar(&registry, 1, None)
        .expect("peer livre")
        .resume_token;
    (registry, token)
}

#[test]
fn outra_conexao_nao_sobrescreve_peer_ativo() {
    let (registry, _token) = com_dono();
    assert_eq!(
        registrar(&registry, 2, None),
        Err(RegisterError::PeerIdInUse)
    );
    assert!(
        registry.unregister("alvo", 1),
        "a conexão do dono segue registrada"
    );
}

#[test]
fn token_errado_nao_vale() {
    let (registry, _token) = com_dono();
    assert_eq!(
        registrar(&registry, 2, Some("chute")),
        Err(RegisterError::PeerIdInUse)
    );
    assert!(registry.unregister("alvo", 1));
}

#[test]
fn dono_retoma_com_o_token_e_o_token_roda() {
    let (registry, token) = com_dono();
    let novo = registrar(&registry, 2, Some(&token)).expect("dono retoma");
    assert_ne!(novo.resume_token, token);
    assert!(
        !registry.unregister("alvo", 1),
        "a conexão antiga perdeu o par"
    );
    assert_eq!(
        registrar(&registry, 3, Some(&token)),
        Err(RegisterError::PeerIdInUse)
    );
}

#[test]
fn peer_que_saiu_pode_ser_registrado_por_outro() {
    let (registry, _token) = com_dono();
    assert!(registry.unregister("alvo", 1));
    assert!(registrar(&registry, 2, None).is_ok());
}

#[test]
fn mesma_conexao_pode_registrar_de_novo() {
    let (registry, _token) = com_dono();
    assert!(registrar(&registry, 1, None).is_ok());
}

#[test]
fn registro_devolve_so_a_identidade_aceita() {
    let registry = PeerRegistry::new();
    let (s1, _l1) = remetente();
    registry
        .register("dono".into(), 1, s1, "vx_a".into(), None, None)
        .expect("livre");
    let (s2, _l2) = remetente();
    let intruso = registry
        .register("intruso".into(), 2, s2, "vx_a".into(), None, None)
        .expect("peer novo entra na sala");
    assert_eq!(
        intruso.address, "",
        "o endereço do dono vivo não é repassado"
    );
    assert!(intruso.dm_pub.is_none());
}

#[test]
fn token_tem_128_bits_em_hex_e_nao_se_repete() {
    let (registry, primeiro) = com_dono();
    let segundo = registrar(&registry, 2, Some(&primeiro))
        .expect("retoma")
        .resume_token;
    for token in [&primeiro, &segundo] {
        assert_eq!(token.len(), 32);
        assert!(token.bytes().all(|b| b.is_ascii_hexdigit()));
    }
    assert_ne!(primeiro, segundo);
}
