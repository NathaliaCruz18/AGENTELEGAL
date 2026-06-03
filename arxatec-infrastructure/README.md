# arxatec-infrastructure

Repositorio de infraestructura Docker para el ecosistema **Arxatec**. Aquí se definen los servicios de base (base de datos, cache, mensajería, búsqueda, etc.) que luego consumen los proyectos de aplicación como:

* `arxatec-service` (backend principal de casos).
* `arxatec-assistant` (RAG / Qdrant).
* `arxatec-marketing` (landing / formularios, etc.).

La idea es separar claramente **infraestructura** de **aplicaciones**, manteniendo todo lo compartido en este repo.

---

## Objetivos del proyecto

* Centralizar la infraestructura común usada por todos los servicios Arxatec.
* Estandarizar nombres de contenedores, redes y puertos.
* Facilitar el levantamiento de entornos locales (`docker compose up`) sin tener que definir Redis, Kafka, Postgres, etc. en cada repositorio.
* Permitir escalar y reemplazar componentes de infraestructura sin tocar el código de las aplicaciones.

---

## Arquitectura general

A nivel conceptual (como en el diagrama), la infraestructura se organiza en "bloques":

### 1. Bloque `arxatec-infrastructure`

Infra compartida para varios servicios:

* **`arxatec_zookeeper`**

  * Imagen: `confluentinc/cp-zookeeper:7.3.2`.
  * Administra el clúster de Kafka.

* **`arxatec_kafka`**

  * Imagen: `confluentinc/cp-kafka:7.3.2`.
  * Broker de mensajería para eventos, colas y comunicación asíncrona.
  * Puertos expuestos:

    * `9092` (acceso desde la máquina host).
    * `29092` (acceso interno dentro de la red Docker).

* **`arxatec_redis`**

  * Imagen: `redis:7-alpine`.
  * Cache, rate limiting, colas simples, almacenamiento temporal.
  * Puerto expuesto: `6381` (host) → `6379` (contenedor).

Estos servicios suelen ser utilizados tanto por `arxatec-service` como por futuros microservicios.

### 2. Bloque `arxatec-service`

En este repo **solo** se define la infraestructura compartida, pero hay servicios que se configuran desde otros repositorios y se conectan a la misma red:

* **`arxatec_postgres`**

  * Imagen: `postgres:15`.
  * Base de datos principal del backend (`arxatec-service`).
  * Puerto típico: `5443` (host) → `5432` (contenedor).

El README de `arxatec-service` describe los detalles de este Postgres. Desde el punto de vista de `arxatec-infrastructure`, simplemente se garantiza que estará conectado a la misma red Docker que el resto de servicios.

### 3. Bloque `arxatec-assistant`

Planificado para manejar la infraestructura del asistente de IA:

* **`arxatec-qdrant`**

  * Imagen esperada: `qdrant/qdrant`.
  * Base de datos vectorial para embeddings, búsqueda semántica y RAG.

Las aplicaciones del repositorio `arxatec-assistant` consumirán este servicio.

### 4. Bloque `arxatec-marketing`

Bloque pensado para servicios de apoyo a marketing (base de datos exclusiva, tracking, etc.).

* **`arxatec-postgress`**

  * Base de datos propia para los módulos de marketing.

---

## Red Docker

Todos los servicios comparten una red lógica llamada, por ejemplo, `arxatec-net`:

```yaml
networks:
  arxatec-net:
    name: arxatec-net
    driver: bridge
```

* `arxatec-infrastructure` crea esta red.
* Otros repos (`arxatec-service`, `arxatec-assistant`, `arxatec-marketing`) la marcan como `external: true` para conectarse.

Esto permite que las aplicaciones se conecten por hostname de contenedor:

* `arxatec_postgres`
* `arxatec_redis`
* `arxatec_kafka`
* `arxatec_zookeeper`
* `arxatec_qdrant`

Sin necesidad de exponer todos los puertos públicamente si no se desea.

---

## Cómo levantar el entorno

1. Clonar el repositorio:

```bash
git clone git@github.com:arxatec/arxatec-infrastructure.git
cd arxatec-infrastructure
```

2. Levantar los servicios:

```bash
docker compose up -d
```

Esto creará/levantará:

* `arxatec_zookeeper`
* `arxatec_kafka`
* `arxatec_redis`

4. Verificar que los contenedores estén corriendo:

```bash
docker ps
```

> Las aplicaciones viven en sus propios repositorios. La infraestructura común vive aquí y se comparte vía red Docker.

> Importante: este repo **no contiene código de aplicaciones**. Solo define contenedores de infraestructura.

