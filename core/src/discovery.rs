use mdns_sd::{ServiceDaemon, ServiceInfo};
use std::collections::HashMap;

pub fn advertise(port: u16) {
    let mdns = ServiceDaemon::new().expect("mdns");
    let host = format!("{}.local.", hostname());
    let ip = local_ip();
    let props = HashMap::new();
    let service = ServiceInfo::new(
        "_moestudio._tcp.local.",
        "moestudio-core",
        &host,
        ip,
        port,
        props,
    ).expect("service info");
    mdns.register(service).expect("register");
}

fn hostname() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "moestudio".into())
}

fn local_ip() -> String {
    // простой способ: UDP-соединение к 8.8.8.8, чтобы узнать локальный IP
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".into()
}
