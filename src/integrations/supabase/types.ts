export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      loyalty_redemptions: {
        Row: { id: string; store_id: string; user_id: string; reward_id: string; status: string }
        Insert: never
        Update: never
        Relationships: []
      }
      loyalty_programs: {
        Row: { store_id: string; enabled: boolean; started_at: string; spend_cents: number; coins_per_step: number; rule_id: string }
        Insert: never
        Update: never
        Relationships: []
      }
      loyalty_accounts: {
        Row: { store_id: string; user_id: string; eligible_cents: number; earned_coins: number; adjustment: number; spent: number }
        Insert: never
        Update: never
        Relationships: []
      }

      store_customer_notes: {
        Row: { store_id: string; customer_id: string; note: string; updated_at: string }
        Insert: { store_id: string; customer_id: string; note?: string; updated_at?: string }
        Update: { store_id?: string; customer_id?: string; note?: string; updated_at?: string }
        Relationships: []
      }
      customer_store_link: {
        Row: {
          created_at: string
          store_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          store_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          store_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_store_link_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          id: string
          user_id: string
          store_id: string | null
          endpoint: string
          p256dh: string
          auth: string
          user_agent: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          store_id?: string | null
          endpoint: string
          p256dh: string
          auth: string
          user_agent?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          store_id?: string | null
          endpoint?: string
          p256dh?: string
          auth?: string
          user_agent?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          }
        ]
      }
      orders: {
        Row: {
          variant_id?: string | null
          variant_name?: string | null
          variant_image_url?: string | null
          created_at: string
          delivery_status: string
          down_payment: number
          id: string
          installment_count: number | null
          payment_status: string
          pix_key: string | null
          product_id: string
          remaining_balance: number | null
          reservation_expires_at: string | null
          sale_type: string | null
          payment_terms: string | null
          signal_amount: number | null
          store_id: string
          total_price: number
          tracking_code: string | null
          user_id: string
          buyer_fiscal_snapshot?: Json | null
        }
        Insert: {
          variant_id?: string | null
          variant_name?: string | null
          variant_image_url?: string | null
          created_at?: string
          delivery_status?: string
          down_payment?: number
          id?: string
          installment_count?: number | null
          payment_status?: string
          pix_key?: string | null
          product_id: string
          remaining_balance?: number | null
          reservation_expires_at?: string | null
          sale_type?: string | null
          payment_terms?: string | null
          signal_amount?: number | null
          store_id: string
          total_price?: number
          tracking_code?: string | null
          user_id: string
          buyer_fiscal_snapshot?: Json | null
        }
        Update: {
          variant_id?: string | null
          variant_name?: string | null
          variant_image_url?: string | null
          created_at?: string
          delivery_status?: string
          down_payment?: number
          id?: string
          installment_count?: number | null
          payment_status?: string
          pix_key?: string | null
          product_id?: string
          remaining_balance?: number | null
          reservation_expires_at?: string | null
          sale_type?: string | null
          payment_terms?: string | null
          signal_amount?: number | null
          store_id?: string
          total_price?: number
          tracking_code?: string | null
          user_id?: string
          buyer_fiscal_snapshot?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      order_installments: {
        Row: {
          id: string
          order_id: string
          installment_number: number
          amount: number
          due_date: string
          status: string
          paid_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          order_id: string
          installment_number: number
          amount: number
          due_date: string
          status?: string
          paid_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          order_id?: string
          installment_number?: number
          amount?: number
          due_date?: string
          status?: string
          paid_at?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_installments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          }
        ]
      }
      products: {
        Row: {
          product_kind?: string
          color_variants?: Json
          brand: string
          created_at: string
          id: string
          image_url: string | null
          is_open: boolean
          model: string
          payment_deadline_hours: number
          payment_deadline_date?: string | null
          price: number
          max_installments?: number | null
          price_2x?: number | null
          installment_price?: number | null
          has_installment_surcharge?: boolean | null
          release_date: string | null
          scale: string
          stock: number
          initial_stock?: number | null
          bulk_discount_threshold?: number | null
          bulk_discount_price?: number | null
          bulk_has_installment_surcharge?: boolean | null
          bulk_installment_price?: number | null
          store_id: string
          slug: string | null
          sku?: string | null
          observation?: string | null
          custom_badge?: string | null
          fiscal_ncm?: string | null
          fiscal_cfop?: string | null
          fiscal_origem?: number | null
          fiscal_unidade?: string | null
          fiscal_csosn?: string | null
          fiscal_cest?: string | null
          fiscal_ibs_cbs_cst?: string | null
          fiscal_ibs_cbs_cclasstrib?: string | null
        }
        Insert: {
          product_kind?: string
          color_variants?: Json
          brand: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_open?: boolean
          model: string
          payment_deadline_hours?: number
          payment_deadline_date?: string | null
          price?: number
          max_installments?: number | null
          price_2x?: number | null
          installment_price?: number | null
          has_installment_surcharge?: boolean | null
          release_date?: string | null
          scale?: string
          stock?: number
          initial_stock?: number | null
          bulk_discount_threshold?: number | null
          bulk_discount_price?: number | null
          bulk_has_installment_surcharge?: boolean | null
          bulk_installment_price?: number | null
          store_id: string
          slug?: string | null
          sku?: string | null
          observation?: string | null
          custom_badge?: string | null
          fiscal_ncm?: string | null
          fiscal_cfop?: string | null
          fiscal_origem?: number | null
          fiscal_unidade?: string | null
          fiscal_csosn?: string | null
          fiscal_cest?: string | null
          fiscal_ibs_cbs_cst?: string | null
          fiscal_ibs_cbs_cclasstrib?: string | null
        }
        Update: {
          product_kind?: string
          color_variants?: Json
          brand?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_open?: boolean
          model?: string
          payment_deadline_hours?: number
          payment_deadline_date?: string | null
          price?: number
          max_installments?: number | null
          price_2x?: number | null
          installment_price?: number | null
          has_installment_surcharge?: boolean | null
          release_date?: string | null
          scale?: string
          stock?: number
          initial_stock?: number | null
          bulk_discount_threshold?: number | null
          bulk_discount_price?: number | null
          bulk_has_installment_surcharge?: boolean | null
          bulk_installment_price?: number | null
          store_id?: string
          slug?: string | null
          sku?: string | null
          observation?: string | null
          custom_badge?: string | null
          fiscal_ncm?: string | null
          fiscal_cfop?: string | null
          fiscal_origem?: number | null
          fiscal_unidade?: string | null
          fiscal_csosn?: string | null
          fiscal_cest?: string | null
          fiscal_ibs_cbs_cst?: string | null
          fiscal_ibs_cbs_cclasstrib?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          id: string
          name: string
          phone: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          id: string
          name?: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      stores: {
        Row: {
          wheels_enabled?: boolean
          contact_email: string | null
          contact_instagram: string | null
          created_at: string
          default_installment_due_day?: number | null
          description: string | null
          favicon_url: string | null
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          pix_key: string | null
          primary_color: string
          slug: string
          status?: string | null
          rejection_reason?: string | null
          whatsapp_number: string | null
          banner_text?: string | null
          stock_display_threshold?: number | null
          show_out_of_stock?: boolean | null
          custom_brands?: string[] | null
          whatsapp_template?: string | null
        }
        Insert: {
          wheels_enabled?: boolean
          contact_email?: string | null
          contact_instagram?: string | null
          created_at?: string
          default_installment_due_day?: number | null
          description?: string | null
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          pix_key?: string | null
          primary_color?: string
          slug: string
          status?: string | null
          rejection_reason?: string | null
          whatsapp_number?: string | null
          banner_text?: string | null
          stock_display_threshold?: number | null
          show_out_of_stock?: boolean | null
          custom_brands?: string[] | null
          whatsapp_template?: string | null
        }
        Update: {
          wheels_enabled?: boolean
          contact_email?: string | null
          contact_instagram?: string | null
          created_at?: string
          default_installment_due_day?: number | null
          description?: string | null
          favicon_url?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          pix_key?: string | null
          primary_color?: string
          slug?: string
          status?: string | null
          rejection_reason?: string | null
          whatsapp_number?: string | null
          banner_text?: string | null
          stock_display_threshold?: number | null
          show_out_of_stock?: boolean | null
          custom_brands?: string[] | null
          whatsapp_template?: string | null
        }
        Relationships: []
      }
      waitlist: {
        Row: {
          created_at: string
          id: string
          product_id: string
          store_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          store_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          store_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_fiscal_settings: {
        Row: {
          store_id: string
          enabled: boolean
          cnpj: string
          razao_social: string
          nome_fantasia: string | null
          inscricao_estadual: string
          inscricao_municipal: string | null
          cnae: string | null
          crt: number
          cep: string
          logradouro: string
          numero: string
          complemento: string | null
          bairro: string
          municipio: string
          codigo_municipio_ibge: string
          uf: string
          telefone: string | null
          environment: string
          homologacao_tested_at: string | null
          production_confirmed_at: string | null
          nfe_series: number
          default_ncm: string
          default_cfop_intra: string
          default_cfop_inter: string
          default_origem: number
          default_unidade: string
          default_csosn: string
          default_ibs_cbs_cst: string | null
          default_ibs_cbs_cclasstrib: string | null
          default_ibs_aliq: number | null
          default_ibs_mun_aliq: number | null
          default_cbs_aliq: number | null
          nat_op: string
          info_complementar: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          store_id: string
          enabled?: boolean
          cnpj?: string
          razao_social?: string
          nome_fantasia?: string | null
          inscricao_estadual?: string
          inscricao_municipal?: string | null
          cnae?: string | null
          crt?: number
          cep?: string
          logradouro?: string
          numero?: string
          complemento?: string | null
          bairro?: string
          municipio?: string
          codigo_municipio_ibge?: string
          uf?: string
          telefone?: string | null
          environment?: string
          homologacao_tested_at?: string | null
          production_confirmed_at?: string | null
          nfe_series?: number
          default_ncm?: string
          default_cfop_intra?: string
          default_cfop_inter?: string
          default_origem?: number
          default_unidade?: string
          default_csosn?: string
          default_ibs_cbs_cst?: string | null
          default_ibs_cbs_cclasstrib?: string | null
          default_ibs_aliq?: number | null
          default_ibs_mun_aliq?: number | null
          default_cbs_aliq?: number | null
          nat_op?: string
          info_complementar?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          store_id?: string
          enabled?: boolean
          cnpj?: string
          razao_social?: string
          nome_fantasia?: string | null
          inscricao_estadual?: string
          inscricao_municipal?: string | null
          cnae?: string | null
          crt?: number
          cep?: string
          logradouro?: string
          numero?: string
          complemento?: string | null
          bairro?: string
          municipio?: string
          codigo_municipio_ibge?: string
          uf?: string
          telefone?: string | null
          environment?: string
          homologacao_tested_at?: string | null
          production_confirmed_at?: string | null
          nfe_series?: number
          default_ncm?: string
          default_cfop_intra?: string
          default_cfop_inter?: string
          default_origem?: number
          default_unidade?: string
          default_csosn?: string
          default_ibs_cbs_cst?: string | null
          default_ibs_cbs_cclasstrib?: string | null
          default_ibs_aliq?: number | null
          default_ibs_mun_aliq?: number | null
          default_cbs_aliq?: number | null
          nat_op?: string
          info_complementar?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      buyer_fiscal_profiles: {
        Row: {
          user_id: string
          document_type: string
          document_number: string
          legal_name: string
          ie: string | null
          email: string | null
          phone: string | null
          cep: string
          logradouro: string
          numero: string
          complemento: string | null
          bairro: string
          municipio: string
          codigo_municipio_ibge: string
          uf: string
          created_at: string
          updated_at: string
        }
        Insert: {
          user_id: string
          document_type?: string
          document_number: string
          legal_name: string
          ie?: string | null
          email?: string | null
          phone?: string | null
          cep: string
          logradouro: string
          numero: string
          complemento?: string | null
          bairro: string
          municipio: string
          codigo_municipio_ibge: string
          uf: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          user_id?: string
          document_type?: string
          document_number?: string
          legal_name?: string
          ie?: string | null
          email?: string | null
          phone?: string | null
          cep?: string
          logradouro?: string
          numero?: string
          complemento?: string | null
          bairro?: string
          municipio?: string
          codigo_municipio_ibge?: string
          uf?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      nfe_sequences: {
        Row: {
          store_id: string
          environment: string
          series: number
          last_number: number
          updated_at: string
        }
        Insert: {
          store_id: string
          environment: string
          series: number
          last_number?: number
          updated_at?: string
        }
        Update: {
          store_id?: string
          environment?: string
          series?: number
          last_number?: number
          updated_at?: string
        }
        Relationships: []
      }
      nfe_documents: {
        Row: {
          id: string
          store_id: string
          order_id: string
          user_id: string
          environment: string
          series: number
          number: number | null
          access_key: string | null
          status: string
          sefaz_status_code: string | null
          sefaz_status_message: string | null
          sefaz_friendly_message: string | null
          protocol_number: string | null
          authorized_at: string | null
          cancelled_at: string | null
          cancel_protocol: string | null
          cancel_justification: string | null
          xml_unsigned: string | null
          xml_signed: string | null
          xml_authorized: string | null
          xml_cancel: string | null
          danfe_storage_path: string | null
          total_value: number
          payload_snapshot: Json
          retention_until: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          store_id: string
          order_id: string
          user_id: string
          environment: string
          series: number
          number?: number | null
          access_key?: string | null
          status?: string
          sefaz_status_code?: string | null
          sefaz_status_message?: string | null
          sefaz_friendly_message?: string | null
          protocol_number?: string | null
          authorized_at?: string | null
          cancelled_at?: string | null
          cancel_protocol?: string | null
          cancel_justification?: string | null
          xml_unsigned?: string | null
          xml_signed?: string | null
          xml_authorized?: string | null
          xml_cancel?: string | null
          danfe_storage_path?: string | null
          total_value?: number
          payload_snapshot?: Json
          retention_until?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          store_id?: string
          order_id?: string
          user_id?: string
          environment?: string
          series?: number
          number?: number | null
          access_key?: string | null
          status?: string
          sefaz_status_code?: string | null
          sefaz_status_message?: string | null
          sefaz_friendly_message?: string | null
          protocol_number?: string | null
          authorized_at?: string | null
          cancelled_at?: string | null
          cancel_protocol?: string | null
          cancel_justification?: string | null
          xml_unsigned?: string | null
          xml_signed?: string | null
          xml_authorized?: string | null
          xml_cancel?: string | null
          danfe_storage_path?: string | null
          total_value?: number
          payload_snapshot?: Json
          retention_until?: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      nfe_events: {
        Row: {
          id: string
          nfe_document_id: string
          store_id: string
          event_type: string
          actor_user_id: string | null
          sefaz_code: string | null
          message: string | null
          metadata: Json
          created_at: string
        }
        Insert: {
          id?: string
          nfe_document_id: string
          store_id: string
          event_type: string
          actor_user_id?: string | null
          sefaz_code?: string | null
          message?: string | null
          metadata?: Json
          created_at?: string
        }
        Update: {
          id?: string
          nfe_document_id?: string
          store_id?: string
          event_type?: string
          actor_user_id?: string | null
          sefaz_code?: string | null
          message?: string | null
          metadata?: Json
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      loyalty_data: { Args: { _store_id?: string; _customer_id?: string; _offset?: number; _search?: string }; Returns: Json }
      loyalty_command: { Args: { _store_id: string; _action: string; _data?: Json }; Returns: Json }

      apply_global_payment: {
        Args: { _store_id: string; _customer_id: string; _request_id: string; _payment_date: string; _payments: Json };
        Returns: Json;
      }
      create_manual_reservations: {
        Args: { _request_id: string; _product_id: string; _quantity: number; _order: Json };
        Returns: string[];
      }
      catalog_page: {
        Args: { _store_id: string; _search?: string; _brand?: string; _scale?: string; _type?: string; _in_stock?: boolean; _sort?: string; _page?: number; _page_size?: number };
        Returns: Json;
      }
      checkout_cart: {
        Args: { _request_id: string; _items: { product_id: string; quantity: number; installments: number; expected_total: number; expected_signal: number }[] };
        Returns: string[];
      }
      create_reservation: { Args: { _product_id: string }; Returns: string }
      expire_stale_orders: { Args: never; Returns: number }
      set_store_wheels_enabled: { Args: { _store_id: string; _enabled: boolean }; Returns: undefined }
      seller_mutate_orders: { Args: {_ids:string[];_patch?:Json;_delete?:boolean}; Returns:number }
      claim_order_push: { Args: {_order_id:string;_kind:string;_field?:string}; Returns:Json }
      is_platform_admin: { Args: never; Returns: boolean }
      is_store_owner: { Args: { _store_id: string }; Returns: boolean }
      migrate_reservations_by_phone: { Args: { p_new_user_id: string; p_phone: string }; Returns: number }
      reservar_miniatura: {
        Args: { p_produto_id: string; p_quantidade: number }
        Returns: boolean
      }
      record_order_payment: {
        Args: { _order_ids: string[]; _amount: number; _due_date?: string; _status?: string }
        Returns: Json
      }
      replace_order_installments: {
        Args: { _order_ids: string[]; _count: number }
        Returns: Json
      }
      seller_orders_page: {
        Args: { _store_id: string; _search?: string; _payment?: string; _delivery?: string; _category?: string; _start_date?: string; _end_date?: string; _focus?: string; _page?: number; _page_size?: number }
        Returns: Json
      }
      seller_clients_page: {
        Args: { _store_id: string; _search?: string; _page?: number; _page_size?: number }
        Returns: Json
      }
      is_store_nfe_enabled: {
        Args: { _store_id: string }
        Returns: boolean
      }
      get_stores_nfe_enabled: {
        Args: { _store_ids: string[] }
        Returns: { store_id: string; enabled: boolean }[]
      }
      attach_buyer_fiscal_snapshot: {
        Args: { _order_ids: string[]; _snapshot: Json }
        Returns: number
      }
      nfe_reserve_or_get_document: {
        Args: { _store_id: string; _order_id: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
