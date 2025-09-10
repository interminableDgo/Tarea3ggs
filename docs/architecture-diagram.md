# Arquitectura Cloud Híbrida para Banca Móvil

## Diagrama Arquitectónico

```mermaid
graph TB
    %% Cliente Móvil
    subgraph "Cliente Móvil"
        MA[Mobile App iOS/Android]
        WA[Web App]
    end

    %% CDN y Load Balancer
    subgraph "Edge Layer"
        CDN[CloudFlare CDN]
        LB[Application Load Balancer]
    end

    %% API Gateway
    subgraph "API Layer"
        AG[API Gateway]
        AUTH[Auth Service]
    end

    %% Nube Pública (AWS)
    subgraph "AWS Cloud - Nube Pública"
        subgraph "Serverless Functions"
            AUTH_FUNC[Auth Function]
            ACCOUNT_FUNC[Account Function]
            TRANSFER_FUNC[Transfer Function]
            PAYMENT_FUNC[Payment Function]
            NOTIF_FUNC[Notification Function]
        end
        
        subgraph "Base de Datos"
            DYNAMO[Amazon DynamoDB]
            RDS[Amazon RDS MySQL]
        end
        
        subgraph "Storage"
            S3[Amazon S3]
            KMS[Amazon KMS]
        end
        
        subgraph "Message Queue"
            SQS[Amazon SQS]
            SNS[Amazon SNS]
        end
        
        subgraph "Monitoring"
            CW[CloudWatch]
            XRAY[X-Ray Tracing]
        end
    end

    %% Nube Privada (On-Premise)
    subgraph "Nube Privada - On-Premise"
        subgraph "Core Banking"
            CBS[Core Banking System]
            LEDGER[General Ledger]
            RISK[Risk Management]
        end
        
        subgraph "Compliance"
            AML[AML System]
            KYC[KYC System]
            AUDIT[Audit System]
        end
        
        subgraph "Infrastructure"
            VPN[VPN Gateway]
            FIREWALL[Firewall]
            PROXY[Reverse Proxy]
        end
    end

    %% Servicios Externos
    subgraph "Servicios Externos"
        SMS[SMS Gateway]
        EMAIL[Email Service]
        PUSH[Push Notifications]
        BANKING[Banking APIs]
        FRAUD[Fraud Detection]
    end

    %% Conexiones Cliente
    MA --> CDN
    WA --> CDN
    CDN --> LB
    LB --> AG

    %% API Gateway
    AG --> AUTH
    AG --> AUTH_FUNC
    AG --> ACCOUNT_FUNC
    AG --> TRANSFER_FUNC
    AG --> PAYMENT_FUNC
    AG --> NOTIF_FUNC

    %% Serverless Functions
    AUTH_FUNC --> DYNAMO
    AUTH_FUNC --> RDS
    ACCOUNT_FUNC --> DYNAMO
    ACCOUNT_FUNC --> RDS
    TRANSFER_FUNC --> DYNAMO
    TRANSFER_FUNC --> SQS
    PAYMENT_FUNC --> DYNAMO
    PAYMENT_FUNC --> S3
    NOTIF_FUNC --> SNS

    %% Conexiones a Nube Privada
    AUTH_FUNC --> VPN
    ACCOUNT_FUNC --> VPN
    TRANSFER_FUNC --> VPN
    PAYMENT_FUNC --> VPN

    %% Nube Privada Interna
    VPN --> FIREWALL
    FIREWALL --> PROXY
    PROXY --> CBS
    PROXY --> LEDGER
    PROXY --> RISK
    PROXY --> AML
    PROXY --> KYC
    PROXY --> AUDIT

    %% Servicios Externos
    NOTIF_FUNC --> SMS
    NOTIF_FUNC --> EMAIL
    NOTIF_FUNC --> PUSH
    PAYMENT_FUNC --> BANKING
    TRANSFER_FUNC --> FRAUD

    %% Monitoring
    AUTH_FUNC --> CW
    ACCOUNT_FUNC --> CW
    TRANSFER_FUNC --> CW
    PAYMENT_FUNC --> CW
    NOTIF_FUNC --> CW

    %% Styling
    classDef aws fill:#ff9900,stroke:#232f3e,stroke-width:2px,color:#fff
    classDef private fill:#0066cc,stroke:#003366,stroke-width:2px,color:#fff
    classDef external fill:#28a745,stroke:#1e7e34,stroke-width:2px,color:#fff
    classDef client fill:#6f42c1,stroke:#5a32a3,stroke-width:2px,color:#fff

    class AUTH_FUNC,ACCOUNT_FUNC,TRANSFER_FUNC,PAYMENT_FUNC,NOTIF_FUNC,DYNAMO,RDS,S3,KMS,SQS,SNS,CW,XRAY aws
    class CBS,LEDGER,RISK,AML,KYC,AUDIT,VPN,FIREWALL,PROXY private
    class SMS,EMAIL,PUSH,BANKING,FRAUD external
    class MA,WA,CDN,LB,AG,AUTH client
```

## Componentes de la Arquitectura

### 1. Cliente Móvil
- **Mobile App**: Aplicación nativa para iOS y Android
- **Web App**: Aplicación web responsive para navegadores

### 2. Edge Layer
- **CloudFlare CDN**: Distribución global de contenido estático
- **Application Load Balancer**: Balanceador de carga para alta disponibilidad

### 3. API Layer
- **API Gateway**: Punto de entrada único para todas las APIs
- **Auth Service**: Servicio de autenticación y autorización

### 4. Nube Pública (AWS)
- **Serverless Functions**: Funciones Lambda para lógica de negocio
- **DynamoDB**: Base de datos NoSQL para datos de alta velocidad
- **RDS MySQL**: Base de datos relacional para datos transaccionales
- **S3**: Almacenamiento de documentos y archivos
- **KMS**: Gestión de claves de encriptación
- **SQS/SNS**: Colas de mensajes y notificaciones
- **CloudWatch/X-Ray**: Monitoreo y trazabilidad

### 5. Nube Privada (On-Premise)
- **Core Banking System**: Sistema bancario principal
- **General Ledger**: Libro mayor contable
- **Risk Management**: Gestión de riesgos
- **AML/KYC**: Cumplimiento regulatorio
- **Audit System**: Sistema de auditoría
- **VPN Gateway**: Conexión segura entre nubes
- **Firewall**: Seguridad perimetral
- **Reverse Proxy**: Proxy inverso para seguridad

### 6. Servicios Externos
- **SMS Gateway**: Envío de mensajes SMS
- **Email Service**: Servicio de correo electrónico
- **Push Notifications**: Notificaciones push
- **Banking APIs**: APIs de otros bancos
- **Fraud Detection**: Detección de fraude

## Flujo de Datos

### Autenticación
1. Cliente envía credenciales
2. API Gateway valida formato
3. Auth Function procesa autenticación
4. Se consulta DynamoDB para verificar usuario
5. Se genera JWT token
6. Se registra en CloudWatch

### Transferencia
1. Cliente solicita transferencia
2. Transfer Function valida datos
3. Se verifica saldo en DynamoDB
4. Se envía mensaje a SQS para procesamiento asíncrono
5. Se conecta a nube privada vía VPN
6. Core Banking System procesa transferencia
7. Se actualiza saldo en DynamoDB
8. Se envía notificación vía SNS

### Pago
1. Cliente escanea QR o ingresa datos
2. Payment Function procesa pago
3. Se valida con sistema de fraude
4. Se actualiza saldo en DynamoDB
5. Se almacena comprobante en S3
6. Se envía notificación al comercio

## Seguridad

### Encriptación
- **En Tránsito**: TLS 1.3 para todas las comunicaciones
- **En Reposo**: KMS para encriptación de datos
- **Aplicación**: JWT tokens con expiración

### Autenticación
- **Multi-factor**: SMS, Email, Push
- **Biométrica**: Huella dactilar, Face ID
- **PIN**: Código de 4 dígitos

### Cumplimiento
- **PCI DSS**: Para datos de tarjetas
- **SOX**: Para reportes financieros
- **GDPR**: Para protección de datos
- **AML/KYC**: Para prevención de lavado

## Escalabilidad

### Horizontal
- **Serverless**: Escalado automático
- **DynamoDB**: Particionado automático
- **S3**: Almacenamiento ilimitado

### Vertical
- **RDS**: Instancias escalables
- **Lambda**: Memoria y CPU configurables

## Disponibilidad

### Redundancia
- **Multi-AZ**: Disponibilidad en múltiples zonas
- **Backup**: Respaldos automáticos
- **Disaster Recovery**: Recuperación ante desastres

### Monitoreo
- **CloudWatch**: Métricas en tiempo real
- **X-Ray**: Trazabilidad de requests
- **Alertas**: Notificaciones automáticas
