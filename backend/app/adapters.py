"""External hardware/GPS adapters for Look After Your Kids."""

EXTERNAL_ADAPTERS = [
    {
        "adapter_id": "school_bus_gps",
        "name": "External School Bus GPS Telemetry Adapter",
        "status": "awaiting_authorized_credentials",
        "required_env_vars": ["LAYK_BUS_GPS_URL", "LAYK_BUS_GPS_API_KEY"],
        "notes": "Connects school-owned AIS-140 / fleet GPS providers. No fabricated live bus positions are shown.",
    },
    {
        "adapter_id": "home_nursery_local_edge",
        "name": "Home Wi-Fi Nursery Camera/Audio Local-Edge Bridge",
        "status": "local_edge_ready",
        "required_env_vars": ["LAYK_EDGE_PAIRING_TOKEN"],
        "notes": "Processes video/audio locally on the home edge device; raw streams never leave the home network.",
    },
]
