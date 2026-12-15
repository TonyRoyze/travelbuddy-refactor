export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  travelbuddy_api: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      register_push_device: { Args: { device_token: string; installation_id: string; environment: string }; Returns: undefined }
      unregister_push_device: { Args: { device_token: string }; Returns: undefined }
      claim_message_push: { Args: { delivery_environment: string }; Returns: Json }
      finish_message_push: { Args: { job_id: string; lease_id: string; outcome: string }; Returns: undefined }

      account: { Args: never; Returns: Json }
      trips: { Args: never; Returns: Json }
      save_trip: { Args: { input: Json; trip_id?: string | null }; Returns: Json }
      delete_trip: { Args: { trip_id: string }; Returns: undefined }
      add_trip_item: { Args: { trip_id: string; input: Json }; Returns: Json }
      remove_trip_item: { Args: { item_id: string }; Returns: undefined }
      supplier_partners: { Args: never; Returns: Json }
      save_supplier_partner: { Args: { input: Json; partner_id?: string | null }; Returns: Json }
      delete_supplier_partner: { Args: { partner_id: string }; Returns: undefined }
      link_package_partner: {
        Args: { package_id: string; partner_id: string; role_label?: string; cost_lkr?: number }
        Returns: Json
      }
      unlink_package_partner: { Args: { link_id: string }; Returns: undefined }
      buddy_application_status: { Args: never; Returns: Json }
      submit_buddy_application: { Args: { application: Json; images: Json }; Returns: Json }
      request_buddy_manual_review: { Args: never; Returns: Json }
      admin_list_buddy_applications: { Args: { status_filter?: string | null }; Returns: Json }
      admin_get_buddy_application: { Args: { applicant_id: string }; Returns: Json }
      admin_buddy_application_image: { Args: { applicant_id: string; image_kind: string; submission?: string | null }; Returns: Json }
      admin_review_buddy_application: {
        Args: {
          applicant_id: string
          submission: string
          decision: string
          message?: string | null
          credentials?: Json | null
        }
        Returns: Json
      }
      admin_requeue_buddy_verification: { Args: { applicant_id: string; submission?: string | null }; Returns: Json }
      claim_buddy_verification_job: { Args: never; Returns: Json }
      check_buddy_credential_duplicates: { Args: { p_account_id: string; p_nic_hmac?: string | null; p_plate?: string | null }; Returns: Json }
      complete_buddy_verification_job: { Args: { p_job_id: string; p_lease_id: string; p_outcome: Json }; Returns: Json }
      fail_buddy_verification_job: {
        Args: {
          p_job_id: string
          p_lease_id: string
          p_error: string
          p_max_attempts?: number
        }
        Returns: Json
      }
      get_buddy_application_image: { Args: { p_account_id: string; p_kind: string; p_submission?: string | null }; Returns: Json }
      sweep_buddy_verification_maintenance: { Args: never; Returns: Json }
      apply_payment_notification: {
        Args: {
          amount: number
          attempt_id: string
          currency: string
          payment_id: string
          status_code: string
        }
        Returns: undefined
      }
      attach_booking_guide: {
        Args: { booking_id: string; guide_id: string; notes?: string }
        Returns: Json
      }
      availability: {
        Args: {
          day: string
          option_index?: number
          package_id: string
          travelers?: number
        }
        Returns: Json
      }
      available_local_guides: { Args: { destination?: string }; Returns: Json }
      begin_payment: {
        Args: { actor_id: string; order_id: string }
        Returns: Json
      }
      booking_chat: { Args: { booking_id: string }; Returns: string }
      booking_guide_addons: { Args: never; Returns: Json }
      bookings: { Args: never; Returns: Json }
      buddy_package: { Args: { package_id: string }; Returns: Json }
      buddy_packages: { Args: never; Returns: Json }
      buddy_profile: { Args: { profile_id: string }; Returns: Json }
      cancel_booking: { Args: { booking_id: string }; Returns: Json }
      cart: { Args: never; Returns: Json }
      catalog: { Args: { filters?: Json }; Returns: Json }
      checkout: { Args: { input: Json }; Returns: Json }
      claim_payment_refund: { Args: never; Returns: Json }
      clear_account_map_pin: { Args: never; Returns: undefined }
      commit_package_upload: {
        Args: { actor_id: string; input: Json }
        Returns: string
      }
      commit_profile_upload: {
        Args: { actor_id: string; expected_revision: number; input: Json }
        Returns: string
      }
      conversations: { Args: never; Returns: Json }
      expire_payment_holds: { Args: never; Returns: undefined }
      finish_payment_refund: {
        Args: { reference?: string; refund_id: string }
        Returns: undefined
      }
      mark_conversation_read: {
        Args: { conversation_id: string; through_message_id: string }
        Returns: undefined
      }
      media_path: { Args: { media_id: string }; Returns: string }
      messages: { Args: { conversation_id: string }; Returns: Json }
      message_page: {
        Args: {
          before_created_at?: string | null
          before_id?: string | null
          conversation_id: string
        }
        Returns: Json
      }
      nearby_areas: { Args: never; Returns: Json }
      nearby_live: { Args: { area_name: string }; Returns: Json }
      nearby_people: { Args: { filters?: Json }; Returns: Json }
      my_map_pin: { Args: never; Returns: Json }
      onboard: {
        Args: {
          account_type: string
          display_name: string
          expected_revision: number
        }
        Returns: Json
      }
      package_detail: { Args: { package_id: string }; Returns: Json }
      package_reservations: { Args: { package_id: string }; Returns: Json }
      payment_order: { Args: { order_id: string }; Returns: Json }
      provider_dashboard: { Args: { filters?: Json }; Returns: Json }
      provider_discovery: { Args: never; Returns: Json }
      provider_heartbeat: { Args: never; Returns: Json }
      review_dashboard: { Args: never; Returns: Json }
      experience_reviews: { Args: { package_id: string }; Returns: Json }
      remove_booking_guide: { Args: { booking_id: string }; Returns: undefined }
      save_buddy_package: {
        Args: { input: Json; package_id?: string }
        Returns: Json
      }
      save_account_map_pin: { Args: { input: Json }; Returns: Json }
      save_meeting_point: { Args: { input: Json }; Returns: Json }
      save_profile: {
        Args: { expected_revision: number; input: Json }
        Returns: Json
      }
      search_people: { Args: { filters?: Json }; Returns: Json }
      search_suggestions: { Args: { query: string }; Returns: Json }
      send_chat_message: {
        Args: { body: string; conversation_id: string; files?: Json; package_id?: string }
        Returns: string
      }
      send_message: {
        Args: { body: string; conversation_id: string }
        Returns: string
      }
      set_live_now: { Args: { live_now: boolean }; Returns: Json }
      set_profile_media: {
        Args: { expected_revision: number; input: Json }
        Returns: Json
      }
      set_provider_accepting: {
        Args: { accepting_requests: boolean }
        Returns: Json
      }
      start_chat: { Args: { package_id: string }; Returns: string }
      submit_review: {
        Args: { booking_id: string; body: string; rating: number }
        Returns: Json
      }
      traveler_plans: { Args: { filters?: Json }; Returns: Json }
      create_traveler_plan: { Args: { input: Json }; Returns: Json }
      update_traveler_plan_status: { Args: { plan_id: string; next_status: string }; Returns: Json }
      delete_traveler_plan: { Args: { plan_id: string }; Returns: undefined }
      traveler_profile: { Args: { profile_id: string }; Returns: Json }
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  travelbuddy_api: {
    Enums: {},
  },
} as const
